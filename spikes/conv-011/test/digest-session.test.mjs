import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import { memoryAdapter } from "better-auth/adapters/memory";
import { betterAuth } from "better-auth";
import pg from "pg";

const { Pool } = pg;
const APP_ORIGIN = "https://pei.example.test";
const SECRET = "conv-011-test-only-secret-at-least-thirty-two-bytes";
const SESSION_TABLE = "pei_conv011_session_digest";

let pool;
let auth;
let digestAdapter;

function digestToken(token) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function tokenValuesFor(where = []) {
  const values = [];
  for (const clause of where) {
    if (clause.field !== "token") continue;
    const candidates = Array.isArray(clause.value)
      ? clause.value
      : [clause.value];
    for (const candidate of candidates) {
      if (typeof candidate === "string") {
        values.push([digestToken(candidate), candidate]);
      }
    }
  }
  return new Map(values);
}

function columnFor(field) {
  switch (field) {
    case "id":
      return '"id"';
    case "token":
      return '"token_digest"';
    case "userId":
      return '"user_id"';
    case "expiresAt":
      return '"expires_at"';
    case "createdAt":
      return "((\"payload\"->>'createdAt')::timestamptz)";
    case "updatedAt":
      return "((\"payload\"->>'updatedAt')::timestamptz)";
    default:
      throw new Error(
        `CONV-011 session adapter does not support where field: ${field}`,
      );
  }
}

function compileWhere(where = []) {
  if (where.some((clause) => clause.connector === "OR")) {
    throw new Error("CONV-011 prototype only supports AND session predicates");
  }

  const values = [];
  const predicates = [];

  for (const clause of where) {
    const column = columnFor(clause.field);
    const operator = clause.operator ?? "eq";
    let value = clause.value;

    if (clause.field === "token") {
      value = Array.isArray(value)
        ? value.map((token) => digestToken(token))
        : typeof value === "string"
          ? digestToken(value)
          : value;
    }

    if (operator === "in" || operator === "not_in") {
      assert.ok(Array.isArray(value), `${operator} expects an array`);
      if (value.length === 0) {
        predicates.push(operator === "in" ? "FALSE" : "TRUE");
        continue;
      }
      values.push(value);
      predicates.push(
        `${column} ${operator === "in" ? "= ANY" : "<> ALL"}($${values.length})`,
      );
      continue;
    }

    if (value === null) {
      if (operator === "eq") predicates.push(`${column} IS NULL`);
      else if (operator === "ne") predicates.push(`${column} IS NOT NULL`);
      else throw new Error(`Unsupported null comparison: ${operator}`);
      continue;
    }

    const sqlOperator = {
      eq: "=",
      ne: "<>",
      gt: ">",
      gte: ">=",
      lt: "<",
      lte: "<=",
    }[operator];

    if (!sqlOperator) {
      throw new Error(`Unsupported session predicate operator: ${operator}`);
    }

    values.push(value);
    predicates.push(`${column} ${sqlOperator} $${values.length}`);
  }

  return {
    sql: predicates.length ? `WHERE ${predicates.join(" AND ")}` : "",
    values,
  };
}

function toSession(row, tokenMap) {
  const session = { ...row.payload };
  const rawToken = tokenMap.get(row.token_digest);
  if (rawToken) session.token = rawToken;
  else delete session.token;
  session.id = row.id;
  session.userId = row.user_id;
  for (const field of ["createdAt", "updatedAt", "expiresAt"]) {
    if (session[field] && !(session[field] instanceof Date)) {
      session[field] = new Date(session[field]);
    }
  }
  session.expiresAt = new Date(row.expires_at);
  return session;
}

function createDigestSessionDatabase(databasePool) {
  const memory = memoryAdapter({
    user: [],
    session: [],
    account: [],
    verification: [],
  });

  const wrap = (adapter, queryable, modelName, includeTransaction) => {
    const isSession = (model) => model === modelName;

    const selectSessions = async (where = [], options = {}) => {
      const compiled = compileWhere(where);
      const values = [...compiled.values];
      const orderColumn = options.sortBy
        ? columnFor(options.sortBy.field)
        : '"id"';
      const direction = options.sortBy?.direction === "desc" ? "DESC" : "ASC";
      let sql = `SELECT "id", "token_digest", "user_id", "expires_at", "payload"
        FROM "${SESSION_TABLE}" ${compiled.sql}
        ORDER BY ${orderColumn} ${direction}`;

      if (Number.isInteger(options.limit) && options.limit >= 0) {
        values.push(options.limit);
        sql += ` LIMIT $${values.length}`;
      }
      if (Number.isInteger(options.offset) && options.offset >= 0) {
        values.push(options.offset);
        sql += ` OFFSET $${values.length}`;
      }

      const result = await queryable.query(sql, values);
      return result.rows;
    };

    const restoreJoin = async (session, join) => {
      if (!join?.user) return session;
      const user = await adapter.findOne({
        model: "user",
        where: [{ field: "id", value: session.userId }],
      });
      return { ...session, user };
    };

    const wrapped = {
      ...adapter,

      create: async ({ model, data, select, forceAllowId }) => {
        if (!isSession(model)) {
          return adapter.create({ model, data, select, forceAllowId });
        }

        const token = data.token;
        if (typeof token !== "string" || token.length < 32) {
          throw new Error(
            "CONV-011 requires a high-entropy opaque session token",
          );
        }

        const id = data.id ?? randomUUID();
        const { token: _rawToken, ...payload } = { ...data, id };
        const tokenDigest = digestToken(token);
        const userId = payload.userId;
        const expiresAt = payload.expiresAt;

        if (typeof userId !== "string" || !expiresAt) {
          throw new Error("CONV-011 session requires userId and expiresAt");
        }

        const result = await queryable.query(
          `INSERT INTO "${SESSION_TABLE}"
            ("id", "token_digest", "user_id", "expires_at", "payload")
           VALUES ($1, $2, $3, $4, $5::jsonb)
           RETURNING "id"`,
          [id, tokenDigest, userId, expiresAt, JSON.stringify(payload)],
        );

        return { ...payload, id: result.rows[0].id, token };
      },

      findOne: async ({ model, where, select, join }) => {
        if (!isSession(model)) {
          return adapter.findOne({ model, where, select, join });
        }
        if (!where?.length) return null;
        const rows = await selectSessions(where, { limit: 1 });
        if (!rows.length) return null;
        const tokenMap = tokenValuesFor(where);
        return restoreJoin(toSession(rows[0], tokenMap), join);
      },

      findMany: async ({
        model,
        where,
        limit,
        offset,
        sortBy,
        select,
        join,
      }) => {
        if (!isSession(model)) {
          return adapter.findMany({
            model,
            where,
            limit,
            offset,
            sortBy,
            select,
            join,
          });
        }
        const rows = await selectSessions(where, { limit, offset, sortBy });
        const tokenMap = tokenValuesFor(where);
        const sessions = rows.map((row) => toSession(row, tokenMap));
        if (!join?.user) return sessions;
        return Promise.all(
          sessions.map((session) => restoreJoin(session, join)),
        );
      },

      update: async ({ model, where, update }) => {
        if (!isSession(model)) return adapter.update({ model, where, update });
        if (!where?.length) return null;

        const rows = await selectSessions(where, { limit: 1 });
        if (!rows.length) return null;
        const current = rows[0];
        const tokenMap = tokenValuesFor(where);
        const oldRawToken = tokenMap.get(current.token_digest);
        const nextRawToken =
          typeof update.token === "string" ? update.token : oldRawToken;
        const merged = { ...current.payload, ...update, id: current.id };
        delete merged.token;
        const nextDigest = nextRawToken
          ? digestToken(nextRawToken)
          : current.token_digest;
        const nextUserId = merged.userId ?? current.user_id;
        const nextExpiry = merged.expiresAt ?? current.expires_at;

        const result = await queryable.query(
          `UPDATE "${SESSION_TABLE}"
             SET "token_digest" = $1,
                 "user_id" = $2,
                 "expires_at" = $3,
                 "payload" = $4::jsonb
           WHERE "id" = $5
             AND "token_digest" = $6
             AND "payload" = $7::jsonb
             AND "user_id" = $8
             AND "expires_at" = $9
           RETURNING "id", "token_digest", "user_id", "expires_at", "payload"`,
          [
            nextDigest,
            nextUserId,
            nextExpiry,
            JSON.stringify(merged),
            current.id,
            current.token_digest,
            JSON.stringify(current.payload),
            current.user_id,
            current.expires_at,
          ],
        );

        if (!result.rows.length) {
          throw new Error("CONV-011 concurrent session update conflict");
        }
        const output = toSession(result.rows[0], new Map());
        if (nextRawToken) output.token = nextRawToken;
        return output;
      },

      updateMany: async ({ model, where, update }) => {
        if (!isSession(model))
          return adapter.updateMany({ model, where, update });
        if (!where?.length)
          throw new Error("CONV-011 refuses an unscoped session updateMany");
        const rows = await selectSessions(where);
        let updatedCount = 0;
        const tokenMap = tokenValuesFor(where);
        for (const row of rows) {
          const oldRawToken = tokenMap.get(row.token_digest);
          const merged = { ...row.payload, ...update, id: row.id };
          delete merged.token;
          const nextRawToken =
            typeof update.token === "string" ? update.token : oldRawToken;
          const result = await queryable.query(
            `UPDATE "${SESSION_TABLE}"
               SET "token_digest" = $1,
                   "user_id" = $2,
                   "expires_at" = $3,
                   "payload" = $4::jsonb
             WHERE "id" = $5
               AND "token_digest" = $6
               AND "payload" = $7::jsonb
               AND "user_id" = $8
               AND "expires_at" = $9`,
            [
              nextRawToken ? digestToken(nextRawToken) : row.token_digest,
              merged.userId ?? row.user_id,
              merged.expiresAt ?? row.expires_at,
              JSON.stringify(merged),
              row.id,
              row.token_digest,
              JSON.stringify(row.payload),
              row.user_id,
              row.expires_at,
            ],
          );
          if (result.rowCount === 1) updatedCount += 1;
        }
        return updatedCount;
      },

      delete: async ({ model, where }) => {
        if (!isSession(model)) return adapter.delete({ model, where });
        if (!where?.length)
          throw new Error("CONV-011 refuses an unscoped session delete");
        const compiled = compileWhere(where);
        await queryable.query(
          `DELETE FROM "${SESSION_TABLE}"
           WHERE "id" = (
             SELECT "id" FROM "${SESSION_TABLE}" ${compiled.sql} LIMIT 1
           )`,
          compiled.values,
        );
      },

      deleteMany: async ({ model, where }) => {
        if (!isSession(model)) return adapter.deleteMany({ model, where });
        if (!where?.length)
          throw new Error("CONV-011 refuses an unscoped session deleteMany");
        const compiled = compileWhere(where);
        const result = await queryable.query(
          `DELETE FROM "${SESSION_TABLE}" ${compiled.sql}`,
          compiled.values,
        );
        return result.rowCount ?? 0;
      },

      count: async ({ model, where }) => {
        if (!isSession(model)) return adapter.count({ model, where });
        const compiled = compileWhere(where);
        const result = await queryable.query(
          `SELECT COUNT(*)::int AS count FROM "${SESSION_TABLE}" ${compiled.sql}`,
          compiled.values,
        );
        return result.rows[0].count;
      },

      consumeOne: async ({ model, where }) => {
        if (!isSession(model)) return adapter.consumeOne({ model, where });
        if (!where?.length)
          throw new Error("CONV-011 refuses an unscoped session consumeOne");
        const compiled = compileWhere(where);
        const result = await queryable.query(
          `WITH selected AS (
             SELECT "id" FROM "${SESSION_TABLE}" ${compiled.sql}
             LIMIT 1 FOR UPDATE SKIP LOCKED
           )
           DELETE FROM "${SESSION_TABLE}"
           WHERE "id" = (SELECT "id" FROM selected)
           RETURNING "id", "token_digest", "user_id", "expires_at", "payload"`,
          compiled.values,
        );
        if (!result.rows.length) return null;
        return toSession(result.rows[0], tokenValuesFor(where));
      },

      incrementOne: async ({ model, where, increment, set }) => {
        if (!isSession(model)) {
          return adapter.incrementOne({ model, where, increment, set });
        }
        throw new Error(
          "CONV-011 session incrementOne is not required by the session lifecycle",
        );
      },
    };

    if (includeTransaction && typeof adapter.transaction === "function") {
      wrapped.transaction = async (callback) => {
        const client = await databasePool.connect();
        await client.query("BEGIN");
        try {
          const result = await adapter.transaction((transactionAdapter) =>
            callback(wrap(transactionAdapter, client, modelName, false)),
          );
          await client.query("COMMIT");
          return result;
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally {
          client.release();
        }
      };
    }

    return wrapped;
  };

  return (options) => {
    const adapter = memory(options);
    digestAdapter = wrap(
      adapter,
      databasePool,
      options.session?.modelName ?? "session",
      true,
    );
    return digestAdapter;
  };
}

async function createSignedInSession(email) {
  const response = await auth.api.signUpEmail({
    body: {
      email,
      password: "conv-011-test-password",
      name: "CONV-011 Test User",
    },
    asResponse: true,
  });
  assert.equal(response.status, 200);
  const sessionCookieHeader = response.headers
    .getSetCookie()
    .find((header) => header.startsWith("__Host-pei_session="));
  assert.ok(sessionCookieHeader, "host-only session cookie should be emitted");
  return sessionCookieHeader.split(";", 1)[0];
}

async function createAdditionalSignedInSession(email) {
  const response = await auth.api.signInEmail({
    body: {
      email,
      password: "conv-011-test-password",
    },
    asResponse: true,
  });
  assert.equal(response.status, 200);
  const sessionCookieHeader = response.headers
    .getSetCookie()
    .find((header) => header.startsWith("__Host-pei_session="));
  assert.ok(
    sessionCookieHeader,
    "second host-only session cookie should be emitted",
  );
  return sessionCookieHeader.split(";", 1)[0];
}

function rawTokenFromCookie(cookie) {
  const cookieValue = decodeURIComponent(
    cookie.slice("__Host-pei_session=".length),
  );
  return cookieValue.split(".", 1)[0];
}

before(async () => {
  const databaseUrl = process.env.DATABASE_URL;
  assert.ok(databaseUrl, "DATABASE_URL is required for CONV-011");

  pool = new Pool({ connectionString: databaseUrl, max: 5 });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS "${SESSION_TABLE}" (
      "id" text PRIMARY KEY,
      "token_digest" text NOT NULL UNIQUE,
      "user_id" text NOT NULL,
      "expires_at" timestamptz NOT NULL,
      "payload" jsonb NOT NULL
    )
  `);
  await pool.query(`TRUNCATE TABLE "${SESSION_TABLE}"`);

  auth = betterAuth({
    appName: "PEI CONV-011 digest-only session prototype",
    baseURL: APP_ORIGIN,
    database: createDigestSessionDatabase(pool),
    secret: SECRET,
    emailAndPassword: { enabled: true },
    session: {
      expiresIn: 3600,
      updateAge: 0,
      cookieCache: { enabled: false },
    },
    advanced: {
      useSecureCookies: false,
      cookies: {
        session_token: {
          name: "__Host-pei_session",
          attributes: {
            path: "/",
            secure: true,
            httpOnly: true,
            sameSite: "lax",
          },
        },
      },
    },
  });
});

after(async () => {
  if (pool) {
    await pool.query(`DROP TABLE IF EXISTS "${SESSION_TABLE}"`);
    await pool.end();
  }
});

test("stores only a SHA-256 session digest and restores the raw token for runtime lookup", async () => {
  const cookie = await createSignedInSession("digest-create-read@example.test");
  const cookieValue = decodeURIComponent(
    cookie.slice("__Host-pei_session=".length),
  );
  const rawToken = cookieValue.split(".", 1)[0];
  assert.ok(rawToken.length >= 32);

  const stored = await pool.query(
    `SELECT "id", "token_digest", "payload" FROM "${SESSION_TABLE}"`,
  );
  assert.equal(stored.rowCount, 1);
  assert.equal(stored.rows[0].token_digest.trim(), digestToken(rawToken));
  assert.equal(stored.rows[0].payload.token, undefined);
  assert.equal(
    JSON.stringify(stored.rows[0]).includes(rawToken),
    false,
    "the raw opaque token must not appear anywhere in the PostgreSQL record",
  );

  const session = await auth.api.getSession({
    headers: new Headers({ cookie }),
  });
  assert.equal(session?.user?.email, "digest-create-read@example.test");
  assert.equal(session?.session?.token, rawToken);

  const context = await auth.$context;
  const listed = await context.adapter.findMany({
    model: "session",
    where: [{ field: "token", value: [rawToken], operator: "in" }],
  });
  assert.equal(listed.length, 1);
  assert.equal(listed[0].token, rawToken);

  const updated = await context.adapter.update({
    model: "session",
    where: [{ field: "token", value: rawToken }],
    update: {
      updatedAt: new Date(),
      expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
    },
  });
  assert.equal(updated?.token, rawToken);

  const afterUpdate = await pool.query(
    `SELECT "token_digest", "payload" FROM "${SESSION_TABLE}"`,
  );
  assert.equal(afterUpdate.rows[0].token_digest.trim(), digestToken(rawToken));
  assert.equal(afterUpdate.rows[0].payload.token, undefined);

  const signOut = await auth.api.signOut({
    headers: new Headers({ cookie }),
    asResponse: true,
  });
  assert.equal(signOut.status, 200);
  const afterSignOut = await pool.query(
    `SELECT COUNT(*)::int AS count FROM "${SESSION_TABLE}"`,
  );
  assert.equal(afterSignOut.rows[0].count, 0);

  const revoked = await auth.api.getSession({
    headers: new Headers({ cookie }),
  });
  assert.equal(revoked, null);
});

test("rotates the session digest when Better Auth rotates the raw session token", async () => {
  const cookie = await createSignedInSession("digest-rotation@example.test");
  const oldToken = rawTokenFromCookie(cookie);
  const newToken = `conv-011-rotated-${randomUUID()}-${randomUUID()}`;
  const context = await auth.$context;

  const updated = await context.internalAdapter.updateSession(oldToken, {
    token: newToken,
    updatedAt: new Date(),
  });
  assert.equal(updated?.token, newToken);

  const stored = await pool.query(
    `SELECT "token_digest", "payload" FROM "${SESSION_TABLE}"`,
  );
  assert.equal(stored.rowCount, 1);
  assert.equal(stored.rows[0].token_digest.trim(), digestToken(newToken));
  assert.notEqual(stored.rows[0].token_digest.trim(), digestToken(oldToken));
  assert.equal(stored.rows[0].payload.token, undefined);

  assert.equal(await context.internalAdapter.findSession(oldToken), null);
  const rotated = await context.internalAdapter.findSession(newToken);
  assert.equal(rotated?.session.token, newToken);

  const oldCookieSession = await auth.api.getSession({
    headers: new Headers({ cookie }),
  });
  assert.equal(oldCookieSession, null);
});

test("allows only one concurrent token rotation from the same session digest", async () => {
  const cookie = await createSignedInSession(
    "digest-concurrent-rotation@example.test",
  );
  const oldToken = rawTokenFromCookie(cookie);
  const firstToken = `conv-011-concurrent-a-${randomUUID()}`;
  const secondToken = `conv-011-concurrent-b-${randomUUID()}`;
  const context = await auth.$context;
  const initial = await context.internalAdapter.findSession(oldToken);
  assert.ok(initial?.session?.id);
  assert.ok(digestAdapter);

  const results = await Promise.allSettled([
    digestAdapter.update({
      model: "session",
      where: [{ field: "token", value: oldToken }],
      update: { token: firstToken, updatedAt: new Date() },
    }),
    digestAdapter.update({
      model: "session",
      where: [{ field: "token", value: oldToken }],
      update: { token: secondToken, updatedAt: new Date() },
    }),
  ]);

  const successful = results.filter(
    (result) => result.status === "fulfilled" && result.value,
  );
  const unsuccessful = results.filter(
    (result) =>
      result.status === "rejected" ||
      (result.status === "fulfilled" && !result.value),
  );
  assert.equal(successful.length, 1);
  assert.equal(unsuccessful.length, 1);
  if (unsuccessful[0].status === "rejected") {
    assert.match(
      String(unsuccessful[0].reason),
      /CONV-011 concurrent session update conflict/,
    );
  } else {
    assert.equal(unsuccessful[0].value, null);
  }

  const winningToken = successful[0].value.token;
  const losingToken = winningToken === firstToken ? secondToken : firstToken;
  assert.ok([firstToken, secondToken].includes(winningToken));

  const stored = await pool.query(
    `SELECT "token_digest", "payload"
       FROM "${SESSION_TABLE}"
      WHERE "id" = $1`,
    [initial.session.id],
  );
  assert.equal(stored.rowCount, 1);
  assert.equal(stored.rows[0].token_digest, digestToken(winningToken));
  assert.equal(stored.rows[0].payload.token, undefined);
  assert.equal(await context.internalAdapter.findSession(oldToken), null);
  assert.equal(await context.internalAdapter.findSession(losingToken), null);

  const restored = await context.internalAdapter.findSession(winningToken);
  assert.equal(restored?.session.token, winningToken);
});

test("revokes every PostgreSQL-backed session for a user", async () => {
  const firstCookie = await createSignedInSession(
    "digest-revoke-all@example.test",
  );
  const firstSession = await auth.api.getSession({
    headers: new Headers({ cookie: firstCookie }),
  });
  assert.ok(firstSession?.user?.id);

  const secondCookie = await createAdditionalSignedInSession(
    "digest-revoke-all@example.test",
  );
  const secondSession = await auth.api.getSession({
    headers: new Headers({ cookie: secondCookie }),
  });
  assert.equal(secondSession?.user?.id, firstSession.user.id);

  const before = await pool.query(
    `SELECT COUNT(*)::int AS count FROM "${SESSION_TABLE}" WHERE "user_id" = $1`,
    [firstSession.user.id],
  );
  assert.equal(before.rows[0].count, 2);

  const context = await auth.$context;
  await context.internalAdapter.deleteUserSessions(firstSession.user.id);

  const afterRevoke = await pool.query(
    `SELECT COUNT(*)::int AS count FROM "${SESSION_TABLE}" WHERE "user_id" = $1`,
    [firstSession.user.id],
  );
  assert.equal(afterRevoke.rows[0].count, 0);

  assert.equal(
    await auth.api.getSession({
      headers: new Headers({ cookie: firstCookie }),
    }),
    null,
  );
  assert.equal(
    await auth.api.getSession({
      headers: new Headers({ cookie: secondCookie }),
    }),
    null,
  );
});
