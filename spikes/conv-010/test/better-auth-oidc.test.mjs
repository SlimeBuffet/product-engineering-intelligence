import assert from "node:assert/strict";
import {
  createHash,
  createSign,
  generateKeyPairSync,
  randomBytes,
} from "node:crypto";
import { createServer } from "node:http";
import test, { after, before } from "node:test";
import { sso } from "@better-auth/sso";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import pg from "pg";

const { Pool } = pg;

const CLIENT_ID = "pei-conv-010";
const CLIENT_SECRET = "conv-010-mock-client-secret";
const APP_ORIGIN = "https://pei.example.test";
const USER_EMAIL = "trader@example.test";
const ACCESS_TOKEN = "conv010-plaintext-access-token";
const REFRESH_TOKEN = "conv010-plaintext-refresh-token";
const ROTATED_ACCESS_TOKEN = "conv010-rotated-access-token";
const ROTATED_REFRESH_TOKEN = "conv010-rotated-refresh-token";
const KEY_ID = "conv010-signing-key";
const DB_SCHEMA = "pei_conv010_better_auth_spike";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const jwk = {
  ...publicKey.export({ format: "jwk" }),
  kid: KEY_ID,
  use: "sig",
  alg: "RS256",
};

const authorizationCodes = new Map();
const issuedRefreshTokens = new Set();
let issuer;
let auth;
let authPool;
let adminPool;
let latestProtocolObservation = null;
let nextIdTokenOverrides = {};
let nextUserInfoSubject = "pei-mock-subject-001";
let refreshGrantCount = 0;

function json(response, status, payload) {
  response.writeHead(status, {
    "cache-control": "no-store",
    "content-type": "application/json; charset=utf-8",
    pragma: "no-cache",
  });
  response.end(JSON.stringify(payload));
}

function signIdToken(nonce, overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(
    JSON.stringify({ alg: "RS256", kid: KEY_ID, typ: "JWT" }),
  ).toString("base64url");
  const claims = {
    aud: overrides.audience ?? CLIENT_ID,
    exp: now + 300,
    iat: now,
    iss: overrides.issuer ?? issuer,
    sub: "pei-mock-subject-001",
  };
  if (nonce !== undefined && nonce !== null) {
    claims.nonce = overrides.nonce ?? nonce;
  }
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const input = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(input);
  signer.end();
  const signature = signer
    .sign(
      overrides.badSignature
        ? generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey
        : privateKey,
    )
    .toString("base64url");
  return `${input}.${signature}`;
}

async function readForm(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

const issuerServer = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", issuer);

  if (
    request.method === "GET" &&
    url.pathname === "/.well-known/openid-configuration"
  ) {
    json(response, 200, {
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
      userinfo_endpoint: `${issuer}/userinfo`,
    });
    return;
  }

  if (request.method === "GET" && url.pathname === "/jwks") {
    json(response, 200, { keys: [jwk] });
    return;
  }

  if (request.method === "GET" && url.pathname === "/authorize") {
    const p = url.searchParams;
    const state = p.get("state");
    const nonce = p.get("nonce");
    const codeChallenge = p.get("code_challenge");
    const redirectUri = p.get("redirect_uri");
    const scopes = p.get("scope")?.split(" ") ?? [];
    const isValid =
      p.get("response_type") === "code" &&
      p.get("client_id") === CLIENT_ID &&
      p.get("code_challenge_method") === "S256" &&
      Boolean(state) &&
      Boolean(codeChallenge) &&
      Boolean(redirectUri) &&
      scopes.includes("openid");

    latestProtocolObservation = {
      statePresent: Boolean(state),
      noncePresent: Boolean(nonce),
      pkceMethod: p.get("code_challenge_method"),
      pkceChallengePresent: Boolean(codeChallenge),
      scope: p.get("scope"),
      validAuthorizationRequest: isValid,
    };

    if (!isValid) {
      json(response, 400, {
        error: "invalid_request",
        observation: latestProtocolObservation,
        parameters: Object.fromEntries(p.entries()),
      });
      return;
    }

    const code = randomBytes(24).toString("base64url");
    authorizationCodes.set(code, {
      challenge: codeChallenge,
      clientId: p.get("client_id"),
      claimsOverrides: nextIdTokenOverrides,
      nonce,
      redirectUri,
    });
    nextIdTokenOverrides = {};

    const callback = new URL(redirectUri);
    callback.searchParams.set("code", code);
    callback.searchParams.set("state", state);
    response.writeHead(302, { location: callback.toString() });
    response.end();
    return;
  }

  if (request.method === "POST" && url.pathname === "/token") {
    const form = await readForm(request);
    const authorization = request.headers.authorization ?? "";
    const expectedBasic = `Basic ${Buffer.from(
      `${CLIENT_ID}:${CLIENT_SECRET}`,
    ).toString("base64")}`;

    if (authorization !== expectedBasic) {
      json(response, 401, { error: "invalid_client" });
      return;
    }

    if (form.get("grant_type") === "refresh_token") {
      const previousToken = form.get("refresh_token");
      if (!previousToken || !issuedRefreshTokens.delete(previousToken)) {
        json(response, 400, { error: "invalid_grant" });
        return;
      }

      refreshGrantCount += 1;
      issuedRefreshTokens.add(ROTATED_REFRESH_TOKEN);
      json(response, 200, {
        access_token: ROTATED_ACCESS_TOKEN,
        expires_in: 600,
        refresh_token: ROTATED_REFRESH_TOKEN,
        scope: "openid email profile offline_access",
        token_type: "Bearer",
      });
      return;
    }

    if (form.get("grant_type") !== "authorization_code") {
      json(response, 400, { error: "unsupported_grant_type" });
      return;
    }

    const code = form.get("code");
    const stored = authorizationCodes.get(code);
    authorizationCodes.delete(code);
    const verifier = form.get("code_verifier") ?? "";
    const challenge = createHash("sha256").update(verifier).digest("base64url");

    if (
      !stored ||
      stored.clientId !== CLIENT_ID ||
      form.get("client_id") !== null ||
      form.get("redirect_uri") !== stored.redirectUri ||
      challenge !== stored.challenge
    ) {
      json(response, 400, {
        error: "invalid_grant",
        error_description:
          "Authorization code, redirect URI or PKCE validation failed",
      });
      return;
    }

    issuedRefreshTokens.add(REFRESH_TOKEN);
    json(response, 200, {
      access_token: ACCESS_TOKEN,
      expires_in: 300,
      id_token: signIdToken(stored.nonce, stored.claimsOverrides),
      refresh_token: REFRESH_TOKEN,
      scope: "openid email profile offline_access",
      token_type: "Bearer",
    });
    return;
  }

  if (request.method === "GET" && url.pathname === "/userinfo") {
    if (request.headers.authorization !== `Bearer ${ACCESS_TOKEN}`) {
      json(response, 401, { error: "invalid_token" });
      return;
    }
    json(response, 200, {
      email: USER_EMAIL,
      email_verified: true,
      name: "PEI Mock User",
      picture: "https://example.test/avatar.png",
      sub: nextUserInfoSubject,
    });
    return;
  }

  json(response, 404, { error: "not_found" });
});

function setCookiePairs(headers) {
  const values =
    typeof headers.getSetCookie === "function"
      ? headers.getSetCookie()
      : [headers.get("set-cookie")].filter(Boolean);
  return values;
}

function mergeCookieHeader(existing, setCookies) {
  const jar = new Map();
  for (const pair of (existing ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)) {
    const index = pair.indexOf("=");
    if (index > 0) jar.set(pair.slice(0, index), pair.slice(index + 1));
  }
  for (const setCookie of setCookies) {
    const pair = setCookie.split(";", 1)[0];
    const index = pair.indexOf("=");
    if (index <= 0) continue;
    const name = pair.slice(0, index);
    const value = pair.slice(index + 1);
    if (value === "") jar.delete(name);
    else jar.set(name, value);
  }
  return [...jar.entries()]
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

async function callAuth(
  path,
  { method = "GET", body, cookie, origin = APP_ORIGIN } = {},
) {
  const headers = new Headers({ origin });
  if (cookie) headers.set("cookie", cookie);
  if (body !== undefined) headers.set("content-type", "application/json");
  return auth.handler(
    new Request(`${APP_ORIGIN}/api/auth${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

async function beginLogin(overrides = {}) {
  nextIdTokenOverrides = overrides;
  nextUserInfoSubject =
    overrides.userInfoSubject ?? "pei-mock-subject-001";
  const response = await callAuth("/sign-in/sso", {
    method: "POST",
    body: {
      providerId: "pei-mock",
      callbackURL: `${APP_ORIGIN}/signed-in`,
      errorCallbackURL: `${APP_ORIGIN}/sso-error`,
    },
  });

  assert.equal(
    response.status,
    200,
    `Better Auth should start an SSO sign-in: ${await response.clone().text()}`,
  );
  const payload = await response.json();
  assert.equal(
    typeof payload.url,
    "string",
    "SSO response should include the IdP URL",
  );

  const cookie = mergeCookieHeader("", setCookiePairs(response.headers));
  const authorizeResponse = await fetch(payload.url, { redirect: "manual" });
  assert.equal(
    authorizeResponse.status,
    302,
    `mock IdP should redirect to callback: ${await authorizeResponse.clone().text()}`,
  );

  const callback = authorizeResponse.headers.get("location");
  assert.ok(callback, "mock IdP should return callback URL");
  return { callback, cookie };
}

async function completeLogin(flow) {
  return callAuth(
    new URL(flow.callback).pathname.replace("/api/auth", "") +
      new URL(flow.callback).search,
    {
      method: "GET",
      cookie: flow.cookie,
      origin: undefined,
    },
  );
}

async function finishLogin(flow) {
  const response = await completeLogin(flow);
  const cookie = mergeCookieHeader(
    flow.cookie,
    setCookiePairs(response.headers),
  );
  return { response, cookie, setCookies: setCookiePairs(response.headers) };
}

function assertErrorRedirect(
  response,
  label,
  expectedPath = "/api/auth/error",
) {
  const location = response.headers.get("location");
  assert.equal(
    response.status,
    302,
    `${label}: expected Better Auth error redirect`,
  );
  assert.ok(location, `${label}: error redirect should include Location`);
  const target = new URL(location, APP_ORIGIN);
  assert.equal(
    target.pathname,
    expectedPath,
    `${label}: expected error route, got ${target.pathname}`,
  );
  assert.ok(
    target.searchParams.has("error"),
    `${label}: error callback should include an error code`,
  );
}

before(async () => {
  const databaseUrl = process.env.DATABASE_URL;
  assert.ok(
    databaseUrl,
    "DATABASE_URL is required for the isolated PostgreSQL test",
  );

  adminPool = new Pool({ connectionString: databaseUrl });
  await adminPool.query(`DROP SCHEMA IF EXISTS ${DB_SCHEMA} CASCADE`);
  await adminPool.query(`CREATE SCHEMA ${DB_SCHEMA}`);

  const scopedUrl = new URL(databaseUrl);
  scopedUrl.searchParams.set("options", `-c search_path=${DB_SCHEMA}`);
  authPool = new Pool({ connectionString: scopedUrl.toString(), max: 5 });

  await new Promise((resolve, reject) => {
    issuerServer.once("error", reject);
    issuerServer.listen(0, "127.0.0.1", resolve);
  });
  const address = issuerServer.address();
  assert.ok(address && typeof address === "object");
  issuer = `http://127.0.0.1:${address.port}`;

  auth = betterAuth({
    appName: "PEI CONV-010 mock",
    baseURL: APP_ORIGIN,
    database: authPool,
    secret: "conv-010-test-only-secret-at-least-thirty-two-bytes",
    trustedOrigins: [APP_ORIGIN, issuer],
    account: {
      encryptOAuthTokens: true,
      storeStateStrategy: "database",
      storeAccountCookie: false,
      accountLinking: {
        disableImplicitLinking: true,
      },
    },
    session: {
      expiresIn: 3600,
      updateAge: 300,
      cookieCache: {
        enabled: false,
      },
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
    plugins: [
      sso({
        providersLimit: 0,
        defaultSSO: [
          {
            providerId: "pei-mock",
            domain: "example.test",
            oidcConfig: {
              issuer,
              clientId: CLIENT_ID,
              clientSecret: CLIENT_SECRET,
              scopes: ["openid", "email", "profile", "offline_access"],
              pkce: true,
              tokenEndpointAuthentication: "client_secret_basic",
            },
          },
        ],
      }),
    ],
  });

  const migrations = await getMigrations(auth.options);
  await migrations.runMigrations();
});

after(async () => {
  await new Promise((resolve) => issuerServer.close(resolve));
  if (authPool) await authPool.end();
  if (adminPool) {
    await adminPool.query(`DROP SCHEMA IF EXISTS ${DB_SCHEMA} CASCADE`);
    await adminPool.end();
  }
});

test("starts OIDC Authorization Code with PKCE S256 and state", async () => {
  const flow = await beginLogin();
  assert.equal(latestProtocolObservation?.validAuthorizationRequest, true);
  assert.equal(latestProtocolObservation?.pkceMethod, "S256");
  assert.equal(latestProtocolObservation?.pkceChallengePresent, true);
  assert.equal(latestProtocolObservation?.statePresent, true);
  assert.equal(latestProtocolObservation?.noncePresent, false);
  assert.ok(flow.cookie.length > 0);
});

test("completes OIDC callback, creates a database session and emits the configured host cookie", async () => {
  const flow = await beginLogin();
  const result = await finishLogin(flow);

  assert.ok(
    result.response.status === 302 || result.response.status === 200,
    `callback should complete; got ${result.response.status}: ${await result.response.clone().text()}`,
  );
  assert.match(
    result.setCookies.join("\n"),
    /__Host-pei_session=/,
    "session cookie must use the ADR-0009 host-only name",
  );

  const sessionCookie = result.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("__Host-pei_session="));
  const responseCookieNames = result.setCookies.map(
    (value) => value.split("=", 1)[0],
  );
  const jarCookieNames = result.cookie
    .split(";")
    .map((part) => part.trim().split("=", 1)[0])
    .filter(Boolean);
  assert.ok(
    sessionCookie,
    `host session cookie should be present; response=${JSON.stringify(responseCookieNames)}, jar=${JSON.stringify(jarCookieNames)}`,
  );

  const cookieHeader = result.setCookies.find((value) =>
    value.startsWith("__Host-pei_session="),
  );
  assert.ok(cookieHeader);
  assert.match(cookieHeader, /; Path=\//i);
  assert.match(cookieHeader, /; Secure/i);
  assert.match(cookieHeader, /; HttpOnly/i);
  assert.match(cookieHeader, /; SameSite=Lax/i);
  assert.doesNotMatch(cookieHeader, /; Domain=/i);

  const sessionResponse = await callAuth("/get-session", {
    cookie: result.cookie,
  });
  assert.equal(sessionResponse.status, 200);
  const session = await sessionResponse.json();
  assert.ok(session?.user?.id);
  assert.equal(session.user.email, USER_EMAIL);

  const table = `"${DB_SCHEMA}"."session"`;
  const stored = await authPool.query(
    `SELECT token FROM ${table} ORDER BY "createdAt" DESC LIMIT 1`,
  );
  assert.equal(stored.rowCount, 1);
  assert.ok(stored.rows[0].token);

  const signedCookieValue = decodeURIComponent(
    sessionCookie.slice("__Host-pei_session=".length),
  );
  const unsignedSessionToken = signedCookieValue.split(".", 1)[0];
  const databaseToken = stored.rows[0].token;
  const databaseStoresRawToken = databaseToken === unsignedSessionToken;
  const databaseStoresSha256 =
    databaseToken ===
    createHash("sha256").update(unsignedSessionToken).digest("hex");

  assert.equal(
    databaseStoresRawToken,
    true,
    "Better Auth 1.7.31 should be checked for raw session-token storage",
  );
  assert.equal(
    databaseStoresSha256,
    false,
    "the adapter should not be assumed to store a SHA-256 digest",
  );
  const storageClassification = databaseStoresSha256
    ? "SHA256"
    : databaseStoresRawToken
      ? "RAW_TOKEN"
      : "OTHER";
  console.log(`CONV010_SESSION_TOKEN_STORAGE=${storageClassification}`);
});

test("stores OAuth access and refresh tokens encrypted in PostgreSQL", async () => {
  const flow = await beginLogin();
  const result = await finishLogin(flow);
  assert.ok(result.response.status === 302 || result.response.status === 200);

  const table = `"${DB_SCHEMA}"."account"`;
  const stored = await authPool.query(
    `SELECT "accessToken", "refreshToken" FROM ${table} ORDER BY "createdAt" DESC LIMIT 1`,
  );
  assert.equal(stored.rowCount, 1);
  assert.ok(stored.rows[0].accessToken);
  assert.ok(stored.rows[0].refreshToken);
  assert.notEqual(stored.rows[0].accessToken, ACCESS_TOKEN);
  assert.notEqual(stored.rows[0].refreshToken, REFRESH_TOKEN);
});

test("rejects callback replay after its state has been consumed", async () => {
  const flow = await beginLogin();
  const first = await finishLogin(flow);
  assert.ok(first.response.status === 302 || first.response.status === 200);

  const replay = await completeLogin(flow);
  assertErrorRedirect(replay, "replayed callback");
});

test("rejects an untrusted Origin on session sign-out", async () => {
  const flow = await beginLogin();
  const result = await finishLogin(flow);
  assert.ok(result.response.status === 302 || result.response.status === 200);

  const signOut = await callAuth("/sign-out", {
    method: "POST",
    body: {},
    cookie: result.cookie,
    origin: "https://attacker.invalid",
  });
  assert.ok(
    signOut.status >= 400,
    `untrusted Origin should not revoke a session, got ${signOut.status}: ${await signOut.clone().text()}`,
  );

  const stillSignedIn = await callAuth("/get-session", {
    cookie: result.cookie,
  });
  assert.ok((await stillSignedIn.json())?.user?.id);
});

test("rejects ID tokens with a mismatched issuer", async () => {
  const flow = await beginLogin({ issuer: `${issuer}/wrong` });
  const callback = await completeLogin(flow);
  assertErrorRedirect(callback, "mismatched issuer", "/sso-error");
});

test("rejects ID tokens for another audience", async () => {
  const flow = await beginLogin({ audience: "other-client" });
  const callback = await completeLogin(flow);
  assertErrorRedirect(callback, "mismatched audience", "/sso-error");
});

test("rejects ID tokens with an invalid JWS signature", async () => {
  const flow = await beginLogin({ badSignature: true });
  const callback = await completeLogin(flow);
  assertErrorRedirect(callback, "invalid JWS signature", "/sso-error");
});

test(
  "rejects UserInfo when its subject does not match the verified ID token",
  async () => {
  const flow = await beginLogin({ userInfoSubject: "different-user-subject" });
  const callback = await completeLogin(flow);
  assertErrorRedirect(callback, "mismatched UserInfo subject", "/sso-error");
  },
);

test(
  "rejects an untrusted OIDC discovery origin before making an outbound request",
  async () => {
  const flow = await beginLogin();
  const signedIn = await finishLogin(flow);
  assert.ok(
    signedIn.response.status === 302 || signedIn.response.status === 200,
  );

  const registrationAuth = betterAuth({
    appName: "PEI CONV-010 untrusted discovery test",
    baseURL: APP_ORIGIN,
    database: authPool,
    secret: "conv-010-test-only-secret-at-least-thirty-two-bytes",
    trustedOrigins: [APP_ORIGIN, issuer],
    session: {
      expiresIn: 3600,
      updateAge: 300,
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
    plugins: [sso({ providersLimit: 1 })],
  });

  let untrustedFetchAttempts = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const requestUrl = new URL(
      typeof input === "string" ? input : input.url,
    );
    if (requestUrl.hostname === "attacker.invalid") {
      untrustedFetchAttempts += 1;
      throw new Error("untrusted discovery request must be blocked");
    }
    return originalFetch(input, init);
  };

  let response;
  try {
    response = await registrationAuth.handler(
      new Request(`${APP_ORIGIN}/api/auth/sso/register`, {
        method: "POST",
        headers: {
          origin: APP_ORIGIN,
          cookie: signedIn.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          providerId: "untrusted-discovery-provider",
          issuer: "https://attacker.invalid",
          domain: "attacker.invalid",
          oidcConfig: {
            clientId: "untrusted-client",
            clientSecret: "untrusted-client-secret",
          },
        }),
      }),
    );
  } finally {
    globalThis.fetch = originalFetch;
  }

  const responseBody = await response.text();
  assert.equal(
    response.status,
    400,
    `untrusted issuer should fail discovery validation: ${responseBody}`,
  );
  assert.match(responseBody, /discovery_untrusted_origin/i);
  assert.equal(
    untrustedFetchAttempts,
    0,
    "the server must reject the untrusted discovery origin before egress",
  );
  },
);

test("records that Better Auth core refresh does not support SSO provider accounts", async () => {
  const flow = await beginLogin();
  const result = await finishLogin(flow);
  assert.ok(result.response.status === 302 || result.response.status === 200);

  const table = `"${DB_SCHEMA}"."account"`;
  const account = await authPool.query(
    `SELECT id, "accessToken", "refreshToken" FROM ${table} ORDER BY "createdAt" DESC LIMIT 1`,
  );
  assert.equal(account.rowCount, 1);
  assert.notEqual(account.rows[0].accessToken, ACCESS_TOKEN);
  assert.notEqual(account.rows[0].refreshToken, REFRESH_TOKEN);

  let refreshError;
  try {
    await auth.api.refreshToken({
      body: { accountId: account.rows[0].id },
      headers: new Headers({ cookie: result.cookie }),
    });
  } catch (error) {
    refreshError = error;
  }

  assert.ok(
    refreshError,
    "core refresh API should reject an unsupported SSO account",
  );
  assert.equal(
    refreshError.body?.code ?? refreshError.code,
    "PROVIDER_NOT_SUPPORTED",
  );
  assert.equal(
    refreshGrantCount,
    0,
    "the mock issuer should not receive a refresh grant from the unsupported API",
  );
});

test("revokes the database-backed session on sign-out", async () => {
  const flow = await beginLogin();
  const result = await finishLogin(flow);
  assert.ok(result.response.status === 302 || result.response.status === 200);

  const before = await callAuth("/get-session", { cookie: result.cookie });
  assert.ok((await before.json())?.user?.id);

  const signOut = await callAuth("/sign-out", {
    method: "POST",
    body: {},
    cookie: result.cookie,
  });
  assert.ok(signOut.status < 400, `sign-out failed with ${signOut.status}`);

  const after = await callAuth("/get-session", { cookie: result.cookie });
  const session = await after.json();
  assert.equal(session, null);
});
