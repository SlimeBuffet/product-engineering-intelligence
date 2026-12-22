import assert from "node:assert/strict";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { createServer } from "node:http";
import test, { after, before } from "node:test";
import * as oidc from "openid-client";
import pg from "pg";

const { Pool } = pg;

const COOKIE_NAME = "__Host-pei_session";
const CLIENT_ID = "pei-conv-011-session-spike";
const CLIENT_SECRET = "mock-client-secret-never-persist";
const ROTATED_CLIENT_SECRET = "mock-client-secret-rotated";
const CLIENT_SECRET_REFERENCE = "vault://pei/dev/mock-oidc-client";
const PROVIDER_CONFIG_ID = "mock-issuer";
const SCHEMA = "pei_conv011_openid_session";
const TABLE = '"session"';
const ADVISORY_LOCK_NAMESPACE = 41101;
const SESSION_TTL_SECONDS = 3600;
const ACTIVE_KEY_VERSION = 1;
const KEY_RING = new Map([[ACTIVE_KEY_VERSION, randomBytes(32)]]);

let adminPool;
let pool;
let mockServer;
let issuer;
let refreshCounter = 0;
let secretManagerReadCount = 0;
let activeClientSecret = CLIENT_SECRET;
const testSecrets = new Map([[CLIENT_SECRET_REFERENCE, CLIENT_SECRET]]);
const validRefreshTokens = new Set(["refresh-initial"]);
const testSecretManager = {
  async getSecret(reference) {
    secretManagerReadCount += 1;
    const secret = testSecrets.get(reference);
    if (!secret) {
      throw new Error("OIDC client secret reference is not configured");
    }
    return secret;
  },
};

function formUrlEncode(value) {
  return encodeURIComponent(value).replace(/(?:[-_.!~*'()]|%20)/g, (part) => {
    if (part === "%20") return "+";
    return `%${part.charCodeAt(0).toString(16).toUpperCase()}`;
  });
}

function formUrlDecode(value) {
  return decodeURIComponent(value.replace(/\+/g, " "));
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "cache-control": "no-store",
    "content-type": "application/json; charset=utf-8",
    pragma: "no-cache",
  });
  response.end(JSON.stringify(payload));
}

async function readForm(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

function digestSessionToken(token) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function associatedData(
  sessionId,
  principalKey,
  issuerUrl,
  subject,
  keyVersion,
) {
  return Buffer.from(
    JSON.stringify([
      "pei-session",
      keyVersion,
      sessionId,
      principalKey,
      issuerUrl,
      subject,
    ]),
    "utf8",
  );
}

function encryptTokenSet(
  tokenSet,
  sessionId,
  principalKey,
  issuerUrl,
  subject,
) {
  const keyVersion = ACTIVE_KEY_VERSION;
  const key = KEY_RING.get(keyVersion);
  assert.ok(key, `missing test encryption key version ${keyVersion}`);

  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(
    associatedData(sessionId, principalKey, issuerUrl, subject, keyVersion),
  );
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(tokenSet), "utf8"),
    cipher.final(),
  ]);

  return {
    version: keyVersion,
    nonce: nonce.toString("base64url"),
    tag: cipher.getAuthTag().toString("base64url"),
    ciphertext: ciphertext.toString("base64url"),
  };
}

function decryptTokenSet(
  envelope,
  sessionId,
  principalKey,
  issuerUrl,
  subject,
) {
  const key = KEY_RING.get(envelope.version);
  if (!key) {
    throw new Error(
      `unknown session encryption key version: ${envelope.version}`,
    );
  }

  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(envelope.nonce, "base64url"),
  );
  decipher.setAAD(
    associatedData(
      sessionId,
      principalKey,
      issuerUrl,
      subject,
      envelope.version,
    ),
  );
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64url"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, "base64url")),
    decipher.final(),
  ]).toString("utf8");
  return JSON.parse(plaintext);
}

async function resolveOidcConfiguration() {
  const result = await pool.query(
    `SELECT "issuer", "client_id", "client_secret_ref"
       FROM "oidc_provider_config"
      WHERE "id" = $1`,
    [PROVIDER_CONFIG_ID],
  );
  const provider = result.rows[0];
  if (!provider) throw new Error("OIDC provider configuration is missing");

  const clientSecret = await testSecretManager.getSecret(
    provider.client_secret_ref,
  );
  return oidc.discovery(
    new URL(provider.issuer),
    provider.client_id,
    {
      redirect_uris: [`${provider.issuer}/callback`],
      response_types: ["code"],
    },
    oidc.ClientSecretBasic(clientSecret),
    { execute: [oidc.allowInsecureRequests] },
  );
}

function cookieFor(rawToken) {
  return `${COOKIE_NAME}=${rawToken}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`;
}

async function createSession({
  principalKey,
  issuerUrl,
  subject,
  tokenSet,
  expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000),
}) {
  const sessionId = randomUUID();
  const rawToken = randomBytes(32).toString("base64url");
  const tokenDigest = digestSessionToken(rawToken);
  const tokenEnvelope = encryptTokenSet(
    tokenSet,
    sessionId,
    principalKey,
    issuerUrl,
    subject,
  );
  await pool.query(
    `INSERT INTO ${TABLE}
      ("id", "token_digest", "principal_key", "issuer", "subject",
       "expires_at", "token_envelope")
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      sessionId,
      tokenDigest,
      principalKey,
      issuerUrl,
      subject,
      expiresAt,
      JSON.stringify(tokenEnvelope),
    ],
  );
  return {
    id: sessionId,
    principalKey,
    rawToken,
    cookie: cookieFor(rawToken),
  };
}

async function lookupSession(rawToken) {
  const result = await pool.query(
    `SELECT "id", "principal_key", "issuer", "subject", "expires_at",
            "token_envelope", "refresh_generation"
       FROM ${TABLE}
      WHERE "token_digest" = $1
        AND "revoked_at" IS NULL
        AND "reauth_required_at" IS NULL
        AND "refresh_pending_at" IS NULL
        AND "expires_at" > now()
      LIMIT 1`,
    [digestSessionToken(rawToken)],
  );
  const row = result.rows[0];
  if (!row) return null;

  return {
    id: row.id,
    principalKey: row.principal_key,
    issuer: row.issuer,
    subject: row.subject,
    expiresAt: new Date(row.expires_at),
    refreshGeneration: Number(row.refresh_generation),
    tokenSet: decryptTokenSet(
      row.token_envelope,
      row.id,
      row.principal_key,
      row.issuer,
      row.subject,
    ),
  };
}

async function rotateSessionToken(oldRawToken) {
  const newRawToken = randomBytes(32).toString("base64url");
  const result = await pool.query(
    `UPDATE ${TABLE}
        SET "token_digest" = $1,
            "updated_at" = now()
      WHERE "token_digest" = $2
        AND "revoked_at" IS NULL
        AND "reauth_required_at" IS NULL
        AND "refresh_pending_at" IS NULL
        AND "expires_at" > now()
      RETURNING "id"`,
    [digestSessionToken(newRawToken), digestSessionToken(oldRawToken)],
  );
  if (result.rowCount !== 1) return null;

  return {
    id: result.rows[0].id,
    rawToken: newRawToken,
    cookie: cookieFor(newRawToken),
  };
}

async function revokeSession(rawToken) {
  const result = await pool.query(
    `UPDATE ${TABLE}
        SET "revoked_at" = now(),
            "updated_at" = now()
      WHERE "token_digest" = $1
        AND "revoked_at" IS NULL`,
    [digestSessionToken(rawToken)],
  );
  return result.rowCount ?? 0;
}

async function revokePrincipalSessions(principalKey) {
  const result = await pool.query(
    `UPDATE ${TABLE}
        SET "revoked_at" = now(),
            "updated_at" = now()
      WHERE "principal_key" = $1
        AND "revoked_at" IS NULL`,
    [principalKey],
  );
  return result.rowCount ?? 0;
}

/**
 * Serialize provider refresh calls across application instances with a
 * PostgreSQL session-level advisory lock. The lock is held across the remote
 * refresh call; the final UPDATE is also compare-and-swap guarded by generation.
 */
async function refreshSessionTokens(sessionId, refreshGrant) {
  const client = await pool.connect();
  let lockAcquired = false;
  try {
    await client.query("SELECT pg_advisory_lock($1, hashtext($2))", [
      ADVISORY_LOCK_NAMESPACE,
      sessionId,
    ]);
    lockAcquired = true;

    const selected = await client.query(
      `SELECT "id", "principal_key", "issuer", "subject", "token_envelope",
              "refresh_generation", "refresh_pending_at", "reauth_required_at"
         FROM ${TABLE}
        WHERE "id" = $1
          AND "revoked_at" IS NULL
          AND "expires_at" > now()
        LIMIT 1`,
      [sessionId],
    );
    const row = selected.rows[0];
    if (!row) {
      throw new Error("session is missing, expired, or revoked");
    }
    if (row.reauth_required_at) {
      throw new Error("session requires reauthentication");
    }
    if (row.refresh_pending_at) {
      // A prior worker persisted its intent but did not commit the rotated
      // token set. The issuer may already have consumed the old refresh token.
      // Never replay it; require a fresh authorization grant instead.
      await client.query(
        `UPDATE ${TABLE}
            SET "refresh_pending_at" = NULL,
                "reauth_required_at" = now(),
                "updated_at" = now()
          WHERE "id" = $1
            AND "refresh_pending_at" IS NOT NULL
            AND "reauth_required_at" IS NULL`,
        [sessionId],
      );
      throw new Error(
        "previous refresh outcome is unknown; session requires reauthentication",
      );
    }

    const generation = Number(row.refresh_generation);
    const currentTokens = decryptTokenSet(
      row.token_envelope,
      row.id,
      row.principal_key,
      row.issuer,
      row.subject,
    );
    if (!currentTokens.refresh_token) {
      throw new Error("session has no refresh token");
    }

    // Persist intent before the network call. If this process or its database
    // connection disappears after the issuer rotates the token, a later worker
    // can detect the unresolved intent and fail closed rather than replaying
    // the old refresh token.
    const intent = await client.query(
      `UPDATE ${TABLE}
          SET "refresh_pending_at" = now(),
              "updated_at" = now()
        WHERE "id" = $1
          AND "refresh_generation" = $2
          AND "refresh_pending_at" IS NULL
          AND "reauth_required_at" IS NULL
          AND "revoked_at" IS NULL
          AND "expires_at" > now()
      RETURNING "id"`,
      [row.id, generation],
    );
    if (intent.rowCount !== 1) {
      throw new Error("could not persist refresh intent");
    }

    let nextTokens;
    try {
      // This is the only call site that talks to the issuer token endpoint.
      nextTokens = await refreshGrant(currentTokens.refresh_token);
      if (!nextTokens.access_token || !nextTokens.refresh_token) {
        throw new Error("issuer did not return a complete rotated token pair");
      }
    } catch (error) {
      // The response may have been lost after the issuer consumed the old
      // one-use refresh token. Do not automatically retry the old token.
      await client.query(
        `UPDATE ${TABLE}
            SET "refresh_pending_at" = NULL,
                "reauth_required_at" = now(),
                "updated_at" = now()
          WHERE "id" = $1
            AND "refresh_generation" = $2
            AND "refresh_pending_at" IS NOT NULL
            AND "reauth_required_at" IS NULL`,
        [row.id, generation],
      );
      throw error;
    }

    const envelope = encryptTokenSet(
      { ...currentTokens, ...nextTokens },
      row.id,
      row.principal_key,
      row.issuer,
      row.subject,
    );
    const updated = await client.query(
      `UPDATE ${TABLE}
          SET "token_envelope" = $1::jsonb,
              "refresh_generation" = "refresh_generation" + 1,
              "refresh_pending_at" = NULL,
              "updated_at" = now()
        WHERE "id" = $2
          AND "refresh_generation" = $3
          AND "refresh_pending_at" IS NOT NULL
          AND "reauth_required_at" IS NULL
          AND "revoked_at" IS NULL
          AND "expires_at" > now()
      RETURNING "refresh_generation"`,
      [JSON.stringify(envelope), row.id, generation],
    );
    if (updated.rowCount !== 1) {
      await client.query(
        `UPDATE ${TABLE}
            SET "refresh_pending_at" = NULL,
                "reauth_required_at" = now(),
                "updated_at" = now()
          WHERE "id" = $1
            AND "refresh_pending_at" IS NOT NULL
            AND "reauth_required_at" IS NULL`,
        [row.id],
      );
      throw new Error("session refresh compare-and-swap failed");
    }

    return {
      tokenSet: { ...currentTokens, ...nextTokens },
      refreshGeneration: Number(updated.rows[0].refresh_generation),
    };
  } finally {
    try {
      if (lockAcquired) {
        await client.query("SELECT pg_advisory_unlock($1, hashtext($2))", [
          ADVISORY_LOCK_NAMESPACE,
          sessionId,
        ]);
      }
    } finally {
      client.release();
    }
  }
}

mockServer = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", issuer);

  if (
    request.method === "GET" &&
    url.pathname === "/.well-known/openid-configuration"
  ) {
    sendJson(response, 200, {
      authorization_endpoint: `${issuer}/authorize`,
      code_challenge_methods_supported: ["S256"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      id_token_signing_alg_values_supported: ["RS256"],
      issuer,
      jwks_uri: `${issuer}/jwks`,
      response_types_supported: ["code"],
      subject_types_supported: ["public"],
      token_endpoint: `${issuer}/token`,
      token_endpoint_auth_methods_supported: ["client_secret_basic"],
    });
    return;
  }

  if (request.method === "POST" && url.pathname === "/token") {
    const basicMatch = request.headers.authorization?.match(/^Basic\s+(.+)$/i);
    let presentedClientId = "";
    let presentedClientSecret = "";

    if (basicMatch) {
      try {
        const decoded = Buffer.from(basicMatch[1], "base64").toString("utf8");
        const separator = decoded.indexOf(":");
        if (separator >= 0) {
          presentedClientId = formUrlDecode(decoded.slice(0, separator));
          presentedClientSecret = formUrlDecode(decoded.slice(separator + 1));
        }
      } catch {
        presentedClientId = "";
        presentedClientSecret = "";
      }
    }

    if (
      presentedClientId !== CLIENT_ID ||
      presentedClientSecret !== activeClientSecret
    ) {
      sendJson(response, 401, { error: "invalid_client" });
      return;
    }

    const form = await readForm(request);
    if (form.get("grant_type") !== "refresh_token") {
      sendJson(response, 400, { error: "unsupported_grant_type" });
      return;
    }

    const presented = form.get("refresh_token");
    if (!presented || !validRefreshTokens.has(presented)) {
      sendJson(response, 400, { error: "invalid_grant" });
      return;
    }

    validRefreshTokens.delete(presented);
    refreshCounter += 1;
    const refreshToken = `refresh-${refreshCounter}`;
    validRefreshTokens.add(refreshToken);
    sendJson(response, 200, {
      access_token: `access-${refreshCounter}`,
      expires_in: 3600,
      refresh_token: refreshToken,
      scope: "openid profile",
      token_type: "Bearer",
    });
    return;
  }

  sendJson(response, 404, { error: "not_found" });
});

before(async () => {
  const databaseUrl = process.env.DATABASE_URL;
  assert.ok(
    databaseUrl,
    "DATABASE_URL is required for the OIDC session prototype",
  );

  adminPool = new Pool({ connectionString: databaseUrl });
  await adminPool.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  await adminPool.query(`CREATE SCHEMA ${SCHEMA}`);

  const scopedUrl = new URL(databaseUrl);
  scopedUrl.searchParams.set("options", `-c search_path=${SCHEMA}`);
  pool = new Pool({ connectionString: scopedUrl.toString(), max: 8 });
  await pool.query(`
    CREATE TABLE ${TABLE} (
      "id" text PRIMARY KEY,
      "token_digest" text NOT NULL UNIQUE,
      "principal_key" text NOT NULL,
      "issuer" text NOT NULL,
      "subject" text NOT NULL,
      "expires_at" timestamptz NOT NULL,
      "token_envelope" jsonb NOT NULL,
      "refresh_generation" bigint NOT NULL DEFAULT 0,
      "refresh_pending_at" timestamptz,
      "reauth_required_at" timestamptz,
      "revoked_at" timestamptz,
      "created_at" timestamptz NOT NULL DEFAULT now(),
      "updated_at" timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(
    `CREATE INDEX "session_principal_idx" ON ${TABLE} ("principal_key")`,
  );
  await pool.query(`
    CREATE TABLE "oidc_provider_config" (
      "id" text PRIMARY KEY,
      "issuer" text NOT NULL,
      "client_id" text NOT NULL,
      "client_secret_ref" text NOT NULL
    )
  `);

  await new Promise((resolve, reject) => {
    mockServer.once("error", reject);
    mockServer.listen(0, "127.0.0.1", resolve);
  });
  const address = mockServer.address();
  assert.ok(address && typeof address === "object");
  issuer = `http://127.0.0.1:${address.port}`;
  await pool.query(
    `INSERT INTO "oidc_provider_config"
      ("id", "issuer", "client_id", "client_secret_ref")
     VALUES ($1, $2, $3, $4)`,
    [PROVIDER_CONFIG_ID, issuer, CLIENT_ID, CLIENT_SECRET_REFERENCE],
  );

  // The runtime resolver reads the client secret by reference; only the
  // reference itself is persisted in the provider configuration table.
  await resolveOidcConfiguration();
});

after(async () => {
  if (pool) await pool.end();
  if (adminPool) {
    await adminPool.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await adminPool.end();
  }
  if (mockServer?.listening) {
    await new Promise((resolve, reject) => {
      mockServer.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test("resolves dynamic IdP credentials from a secret reference without persisting plaintext", async () => {
  const readsBefore = secretManagerReadCount;
  const storedProvider = await pool.query(
    `SELECT "issuer", "client_id", "client_secret_ref"
       FROM "oidc_provider_config"
      WHERE "id" = $1`,
    [PROVIDER_CONFIG_ID],
  );
  assert.equal(storedProvider.rowCount, 1);
  assert.equal(
    storedProvider.rows[0].client_secret_ref,
    CLIENT_SECRET_REFERENCE,
  );
  assert.equal(
    JSON.stringify(storedProvider.rows[0]).includes(CLIENT_SECRET),
    false,
  );

  const configuration = await resolveOidcConfiguration();
  assert.equal(secretManagerReadCount, readsBefore + 1);

  validRefreshTokens.clear();
  validRefreshTokens.add("refresh-secret-probe");
  refreshCounter = 0;
  const tokens = await oidc.refreshTokenGrant(
    configuration,
    "refresh-secret-probe",
  );
  assert.equal(tokens.access_token, "access-1");
  assert.equal(validRefreshTokens.has("refresh-1"), true);

  const storedAgain = await pool.query(
    `SELECT "client_secret_ref" FROM "oidc_provider_config" WHERE "id" = $1`,
    [PROVIDER_CONFIG_ID],
  );
  assert.equal(JSON.stringify(storedAgain.rows).includes(CLIENT_SECRET), false);
});

test("re-resolves rotated IdP client secrets from the same provider reference", async () => {
  validRefreshTokens.clear();
  validRefreshTokens.add("refresh-secret-rotation");
  refreshCounter = 0;

  const readsBefore = secretManagerReadCount;
  const oldConfiguration = await resolveOidcConfiguration();
  testSecrets.set(CLIENT_SECRET_REFERENCE, ROTATED_CLIENT_SECRET);
  activeClientSecret = ROTATED_CLIENT_SECRET;

  await assert.rejects(
    oidc.refreshTokenGrant(oldConfiguration, "refresh-secret-rotation"),
    (error) => error.error === "invalid_client",
  );

  const freshConfiguration = await resolveOidcConfiguration();
  assert.equal(secretManagerReadCount, readsBefore + 2);
  const rotated = await oidc.refreshTokenGrant(
    freshConfiguration,
    "refresh-secret-rotation",
  );
  assert.equal(rotated.access_token, "access-1");
  assert.equal(validRefreshTokens.has("refresh-1"), true);

  const storedProvider = await pool.query(
    `SELECT "client_secret_ref" FROM "oidc_provider_config" WHERE "id" = $1`,
    [PROVIDER_CONFIG_ID],
  );
  assert.equal(
    storedProvider.rows[0].client_secret_ref,
    CLIENT_SECRET_REFERENCE,
  );
  assert.equal(
    JSON.stringify(storedProvider.rows).includes(ROTATED_CLIENT_SECRET),
    false,
  );
});

test("stores only a session-token digest and encrypted OIDC tokens, then restores by cookie", async () => {
  const initialTokens = {
    access_token: "access-plaintext-initial",
    id_token: "id-plaintext-initial",
    refresh_token: "refresh-plaintext-initial",
    token_type: "Bearer",
  };
  const session = await createSession({
    principalKey: `${issuer}|subject-session-001`,
    issuerUrl: issuer,
    subject: "subject-session-001",
    tokenSet: initialTokens,
  });

  assert.match(session.cookie, /^__Host-pei_session=/);
  assert.match(session.cookie, /; Path=\//);
  assert.match(session.cookie, /; Secure/i);
  assert.match(session.cookie, /; HttpOnly/i);
  assert.match(session.cookie, /; SameSite=Lax/i);
  assert.match(session.cookie, /; Max-Age=3600/i);
  assert.doesNotMatch(session.cookie, /; Domain=/i);

  const stored = await pool.query(
    `SELECT "token_digest", "token_envelope" FROM ${TABLE} WHERE "id" = $1`,
    [session.id],
  );
  assert.equal(stored.rowCount, 1);
  assert.equal(
    stored.rows[0].token_digest,
    digestSessionToken(session.rawToken),
  );
  assert.equal(stored.rows[0].token_envelope.version, ACTIVE_KEY_VERSION);
  const storedJson = JSON.stringify(stored.rows[0]);
  assert.equal(storedJson.includes(session.rawToken), false);
  assert.equal(storedJson.includes(initialTokens.access_token), false);
  assert.equal(storedJson.includes(initialTokens.refresh_token), false);
  assert.equal(storedJson.includes(initialTokens.id_token), false);
  assert.throws(
    () =>
      decryptTokenSet(
        stored.rows[0].token_envelope,
        session.id,
        session.principalKey,
        issuer,
        "different-subject",
      ),
    /authenticate data/i,
  );

  const restored = await lookupSession(session.rawToken);
  assert.equal(restored?.id, session.id);
  assert.deepEqual(restored?.tokenSet, initialTokens);
});

test("rotates the opaque session cookie with a single-winner compare-and-swap", async () => {
  const session = await createSession({
    principalKey: `${issuer}|subject-session-rotation`,
    issuerUrl: issuer,
    subject: "subject-session-rotation",
    tokenSet: {
      access_token: "access-rotation",
      refresh_token: "refresh-rotation",
      token_type: "Bearer",
    },
  });

  const attempts = await Promise.all([
    rotateSessionToken(session.rawToken),
    rotateSessionToken(session.rawToken),
  ]);
  const winners = attempts.filter(Boolean);
  assert.equal(winners.length, 1);
  assert.equal(await lookupSession(session.rawToken), null);

  const newSession = await lookupSession(winners[0].rawToken);
  assert.equal(newSession?.id, session.id);
  assert.match(winners[0].cookie, /^__Host-pei_session=/);
  const stored = await pool.query(
    `SELECT "token_digest" FROM ${TABLE} WHERE "id" = $1`,
    [session.id],
  );
  assert.equal(
    stored.rows[0].token_digest,
    digestSessionToken(winners[0].rawToken),
  );
});

test("serializes concurrent openid-client refresh grants and persists the newest token generation", async () => {
  validRefreshTokens.clear();
  validRefreshTokens.add("refresh-initial");
  refreshCounter = 0;

  const session = await createSession({
    principalKey: `${issuer}|subject-refresh-001`,
    issuerUrl: issuer,
    subject: "subject-refresh-001",
    tokenSet: {
      access_token: "access-initial",
      refresh_token: "refresh-initial",
      token_type: "Bearer",
    },
  });

  const grant = async (refreshToken) =>
    oidc.refreshTokenGrant(await resolveOidcConfiguration(), refreshToken);
  const results = await Promise.all([
    refreshSessionTokens(session.id, grant),
    refreshSessionTokens(session.id, grant),
  ]);

  assert.deepEqual(
    results.map((item) => item.refreshGeneration).sort(),
    [1, 2],
  );
  assert.equal(
    new Set(results.map((item) => item.tokenSet.refresh_token)).size,
    2,
  );

  const stored = await pool.query(
    `SELECT "token_envelope", "refresh_generation" FROM ${TABLE} WHERE "id" = $1`,
    [session.id],
  );
  assert.equal(Number(stored.rows[0].refresh_generation), 2);

  const current = await lookupSession(session.rawToken);
  assert.equal(current?.refreshGeneration, 2);
  assert.equal(current?.tokenSet.refresh_token, "refresh-2");
  assert.equal(current?.tokenSet.access_token, "access-2");
  await assert.rejects(async () =>
    oidc.refreshTokenGrant(await resolveOidcConfiguration(), "refresh-initial"),
  );
});

test("does not expose or rotate a session while refresh outcome is unresolved", async () => {
  const session = await createSession({
    principalKey: `${issuer}|subject-refresh-pending`,
    issuerUrl: issuer,
    subject: "subject-refresh-pending",
    tokenSet: {
      access_token: "access-pending",
      refresh_token: "refresh-pending",
      token_type: "Bearer",
    },
  });

  await pool.query(
    `UPDATE ${TABLE}
        SET "refresh_pending_at" = now()
      WHERE "id" = $1`,
    [session.id],
  );

  assert.equal(await lookupSession(session.rawToken), null);
  assert.equal(await rotateSessionToken(session.rawToken), null);

  const stored = await pool.query(
    `SELECT "token_digest", "refresh_pending_at", "reauth_required_at"
       FROM ${TABLE}
      WHERE "id" = $1`,
    [session.id],
  );
  assert.equal(
    stored.rows[0].token_digest,
    digestSessionToken(session.rawToken),
  );
  assert.ok(stored.rows[0].refresh_pending_at);
  assert.equal(stored.rows[0].reauth_required_at, null);
});

test("fails closed after a process restart finds an unresolved refresh intent", async () => {
  validRefreshTokens.clear();
  validRefreshTokens.add("refresh-interrupted");
  refreshCounter = 0;

  const session = await createSession({
    principalKey: `${issuer}|subject-refresh-interrupted`,
    issuerUrl: issuer,
    subject: "subject-refresh-interrupted",
    tokenSet: {
      access_token: "access-interrupted",
      refresh_token: "refresh-interrupted",
      token_type: "Bearer",
    },
  });
  await pool.query(
    `UPDATE ${TABLE}
        SET "refresh_pending_at" = now()
      WHERE "id" = $1`,
    [session.id],
  );

  let grantCalls = 0;
  await assert.rejects(
    refreshSessionTokens(session.id, async () => {
      grantCalls += 1;
      throw new Error("must not replay a refresh token after restart");
    }),
    /previous refresh outcome is unknown; session requires reauthentication/,
  );

  assert.equal(grantCalls, 0);
  const stored = await pool.query(
    `SELECT "refresh_pending_at", "reauth_required_at", "refresh_generation"
       FROM ${TABLE}
      WHERE "id" = $1`,
    [session.id],
  );
  assert.equal(stored.rows[0].refresh_pending_at, null);
  assert.ok(stored.rows[0].reauth_required_at);
  assert.equal(Number(stored.rows[0].refresh_generation), 0);
  assert.equal(await lookupSession(session.rawToken), null);
  assert.equal(validRefreshTokens.has("refresh-interrupted"), true);
});

test("requires reauthentication when the issuer rotates a token but the response is lost", async () => {
  validRefreshTokens.clear();
  validRefreshTokens.add("refresh-response-lost");
  refreshCounter = 0;

  const session = await createSession({
    principalKey: `${issuer}|subject-refresh-response-lost`,
    issuerUrl: issuer,
    subject: "subject-refresh-response-lost",
    tokenSet: {
      access_token: "access-response-lost",
      refresh_token: "refresh-response-lost",
      token_type: "Bearer",
    },
  });

  await assert.rejects(
    refreshSessionTokens(session.id, async (refreshToken) => {
      assert.equal(refreshToken, "refresh-response-lost");
      validRefreshTokens.delete(refreshToken);
      refreshCounter += 1;
      validRefreshTokens.add("refresh-response-lost-rotated");
      throw new Error("simulated connection reset after issuer-side rotation");
    }),
    /simulated connection reset after issuer-side rotation/,
  );

  const stored = await pool.query(
    `SELECT "refresh_pending_at", "reauth_required_at", "refresh_generation"
       FROM ${TABLE}
      WHERE "id" = $1`,
    [session.id],
  );
  assert.equal(stored.rows[0].refresh_pending_at, null);
  assert.ok(stored.rows[0].reauth_required_at);
  assert.equal(Number(stored.rows[0].refresh_generation), 0);
  assert.equal(await lookupSession(session.rawToken), null);
  assert.equal(validRefreshTokens.has("refresh-response-lost"), false);
  assert.equal(validRefreshTokens.has("refresh-response-lost-rotated"), true);
});

test("does not persist rotated tokens if the session expires during the remote refresh", async () => {
  validRefreshTokens.clear();
  validRefreshTokens.add("refresh-expiring");
  refreshCounter = 0;

  const session = await createSession({
    principalKey: `${issuer}|subject-refresh-expiry`,
    issuerUrl: issuer,
    subject: "subject-refresh-expiry",
    tokenSet: {
      access_token: "access-expiring",
      refresh_token: "refresh-expiring",
      token_type: "Bearer",
    },
  });

  await assert.rejects(
    () =>
      refreshSessionTokens(session.id, async (refreshToken) => {
        assert.equal(refreshToken, "refresh-expiring");

        // Model a successful issuer-side rotation followed by the session
        // expiring before PEI can persist the returned token pair.
        await pool.query(
          `UPDATE ${TABLE}
              SET "expires_at" = now() - interval '1 second'
            WHERE "id" = $1`,
          [session.id],
        );
        validRefreshTokens.delete(refreshToken);
        validRefreshTokens.add("refresh-expired-rotated");
        return {
          access_token: "access-expired-rotated",
          refresh_token: "refresh-expired-rotated",
          token_type: "Bearer",
        };
      }),
    /session refresh compare-and-swap failed/,
  );

  const stored = await pool.query(
    `SELECT "token_envelope", "refresh_generation"
       FROM ${TABLE}
      WHERE "id" = $1`,
    [session.id],
  );
  assert.equal(Number(stored.rows[0].refresh_generation), 0);
  const persistedTokens = decryptTokenSet(
    stored.rows[0].token_envelope,
    session.id,
    session.principalKey,
    issuer,
    "subject-refresh-expiry",
  );
  assert.equal(persistedTokens.refresh_token, "refresh-expiring");
  assert.equal(await lookupSession(session.rawToken), null);
  assert.equal(validRefreshTokens.has("refresh-expiring"), false);
  assert.equal(validRefreshTokens.has("refresh-expired-rotated"), true);
});

test("revokes all sessions for a principal and prevents cookie reuse", async () => {
  const principalKey = `${issuer}|subject-revoke-all`;
  const first = await createSession({
    principalKey,
    issuerUrl: issuer,
    subject: "subject-revoke-all",
    tokenSet: { access_token: "access-one", refresh_token: "refresh-one" },
  });
  const second = await createSession({
    principalKey,
    issuerUrl: issuer,
    subject: "subject-revoke-all",
    tokenSet: { access_token: "access-two", refresh_token: "refresh-two" },
  });

  assert.equal(await revokePrincipalSessions(principalKey), 2);
  assert.equal(await lookupSession(first.rawToken), null);
  assert.equal(await lookupSession(second.rawToken), null);
  assert.equal(await revokeSession(first.rawToken), 0);
});
