import assert from "node:assert/strict";
import {
  createHash,
  createSign,
  generateKeyPairSync,
  randomBytes,
} from "node:crypto";
import { createServer } from "node:http";
import test, { after, before } from "node:test";
import * as oidc from "openid-client";

const CLIENT_ID = "pei-conv-009-spike";
const signingKeyId = "conv-009-test-key";
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const { privateKey: wrongPrivateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const exportedPublicKey = publicKey.export({ format: "jwk" });
const publicJwk = {
  ...exportedPublicKey,
  kid: signingKeyId,
  use: "sig",
  alg: "RS256",
};

const authorizationCodes = new Map();
const refreshTokens = new Set();
const transactions = new Map();

let issuer;
let redirectUri;
let configuration;
let refreshSequence = 0;

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "cache-control": "no-store",
    "content-type": "application/json; charset=utf-8",
    pragma: "no-cache",
  });
  response.end(JSON.stringify(payload));
}

function signIdToken(nonce, overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(
    JSON.stringify({ alg: "RS256", kid: signingKeyId, typ: "JWT" }),
  ).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      aud: overrides.audience ?? CLIENT_ID,
      exp: overrides.exp ?? now + 300,
      iat: now,
      iss: overrides.issuer ?? issuer,
      nonce: overrides.nonce ?? nonce,
      sub: "mock-user-001",
    }),
  ).toString("base64url");
  const signingInput = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = signer
    .sign(overrides.badSignature ? wrongPrivateKey : privateKey)
    .toString("base64url");
  return `${signingInput}.${signature}`;
}

async function readForm(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

function issueRefreshToken() {
  refreshSequence += 1;
  const suffix = randomBytes(8).toString("hex");
  const token = `mock-refresh-${refreshSequence}-${suffix}`;
  refreshTokens.add(token);
  return token;
}

function invalidGrant(response, description) {
  sendJson(response, 400, {
    error: "invalid_grant",
    error_description: description,
  });
}

const mockServer = createServer(async (request, response) => {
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
      token_endpoint_auth_methods_supported: ["none"],
    });
    return;
  }

  if (request.method === "GET" && url.pathname === "/jwks") {
    sendJson(response, 200, { keys: [publicJwk] });
    return;
  }

  if (request.method === "GET" && url.pathname === "/authorize") {
    const parameters = url.searchParams;
    const callback = parameters.get("redirect_uri");
    const state = parameters.get("state");
    const nonce = parameters.get("nonce");
    const challenge = parameters.get("code_challenge");

    if (
      parameters.get("response_type") !== "code" ||
      !parameters.get("scope")?.split(" ").includes("openid") ||
      parameters.get("client_id") !== CLIENT_ID ||
      parameters.get("code_challenge_method") !== "S256" ||
      !challenge ||
      !state ||
      !nonce ||
      callback !== redirectUri
    ) {
      sendJson(response, 400, { error: "invalid_request" });
      return;
    }

    const code = randomBytes(24).toString("base64url");
    const transaction = transactions.get(state);
    authorizationCodes.set(code, {
      challenge,
      clientId: parameters.get("client_id"),
      idTokenOverrides: transaction?.idTokenOverrides ?? {},
      nonce,
      redirectUri: callback,
    });

    const callbackUrl = new URL(callback);
    callbackUrl.searchParams.set("code", code);
    callbackUrl.searchParams.set("state", state);
    response.writeHead(302, { location: callbackUrl.toString() });
    response.end();
    return;
  }

  if (request.method === "POST" && url.pathname === "/token") {
    const form = await readForm(request);
    const grantType = form.get("grant_type");

    if (form.get("client_id") !== CLIENT_ID) {
      invalidGrant(response, "Unexpected client identifier");
      return;
    }

    if (grantType === "authorization_code") {
      const code = form.get("code");
      const authorization = authorizationCodes.get(code);
      authorizationCodes.delete(code);

      if (
        !authorization ||
        form.get("redirect_uri") !== authorization.redirectUri ||
        authorization.clientId !== CLIENT_ID
      ) {
        invalidGrant(
          response,
          "Unknown, reused, or mismatched authorization code",
        );
        return;
      }

      const verifier = form.get("code_verifier") ?? "";
      const computedChallenge = createHash("sha256")
        .update(verifier)
        .digest("base64url");

      if (computedChallenge !== authorization.challenge) {
        invalidGrant(response, "PKCE S256 verification failed");
        return;
      }

      sendJson(response, 200, {
        access_token: `mock-access-${randomBytes(12).toString("hex")}`,
        expires_in: 300,
        id_token: signIdToken(
          authorization.nonce,
          authorization.idTokenOverrides,
        ),
        refresh_token: issueRefreshToken(),
        scope: "openid",
        token_type: "Bearer",
      });
      return;
    }

    if (grantType === "refresh_token") {
      const previousToken = form.get("refresh_token");
      if (!previousToken || !refreshTokens.delete(previousToken)) {
        invalidGrant(
          response,
          "Refresh token is invalid or has already been rotated",
        );
        return;
      }

      sendJson(response, 200, {
        access_token: `mock-access-${randomBytes(12).toString("hex")}`,
        expires_in: 300,
        refresh_token: issueRefreshToken(),
        scope: "openid",
        token_type: "Bearer",
      });
      return;
    }

    sendJson(response, 400, { error: "unsupported_grant_type" });
    return;
  }

  sendJson(response, 404, { error: "not_found" });
});

async function beginAuthorization(idTokenOverrides = {}) {
  const codeVerifier = oidc.randomPKCECodeVerifier();
  const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier);
  const state = oidc.randomState();
  const nonce = oidc.randomNonce();

  transactions.set(state, {
    codeVerifier,
    idTokenOverrides,
    nonce,
    state,
  });

  return oidc.buildAuthorizationUrl(configuration, {
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    nonce,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid",
    state,
  });
}

async function completeCallback(callbackUrl) {
  const url = new URL(callbackUrl);
  const state = url.searchParams.get("state");
  const transaction = state ? transactions.get(state) : undefined;

  if (!transaction) {
    throw new Error("Unknown or replayed authorization state");
  }

  // Consume state before I/O to prevent concurrent callback reuse.
  transactions.delete(state);

  return oidc.authorizationCodeGrant(configuration, url, {
    expectedNonce: transaction.nonce,
    expectedState: transaction.state,
    pkceCodeVerifier: transaction.codeVerifier,
  });
}

async function issueAuthorizationCallback(idTokenOverrides = {}) {
  const authorizationUrl = await beginAuthorization(idTokenOverrides);
  const response = await fetch(authorizationUrl, { redirect: "manual" });
  assert.equal(
    response.status,
    302,
    "mock authorization endpoint should redirect",
  );
  const callbackUrl = response.headers.get("location");
  assert.ok(
    callbackUrl,
    "authorization response should include a callback URL",
  );
  return callbackUrl;
}

async function performAuthorizationCodeFlow() {
  const callbackUrl = await issueAuthorizationCallback();
  return { callbackUrl, tokens: await completeCallback(callbackUrl) };
}

before(async () => {
  await new Promise((resolve, reject) => {
    mockServer.once("error", reject);
    mockServer.listen(0, "127.0.0.1", resolve);
  });

  const address = mockServer.address();
  assert.ok(address && typeof address === "object");
  issuer = `http://127.0.0.1:${address.port}`;
  redirectUri = `${issuer}/callback`;

  // HTTP is allowed only for this loopback mock server, never for production.
  configuration = await oidc.discovery(
    new URL(issuer),
    CLIENT_ID,
    {
      redirect_uris: [redirectUri],
      response_types: ["code"],
    },
    oidc.None(),
    {
      execute: [oidc.allowInsecureRequests, oidc.enableNonRepudiationChecks],
    },
  );
});

after(async () => {
  await new Promise((resolve, reject) => {
    mockServer.close((error) => (error ? reject(error) : resolve()));
  });
});

test("accepts a valid code flow with PKCE, state, and nonce", async () => {
  const { tokens } = await performAuthorizationCodeFlow();
  const claims = tokens.claims();

  assert.equal(claims?.iss, issuer);
  assert.equal(claims?.aud, CLIENT_ID);
  assert.equal(claims?.sub, "mock-user-001");
  assert.equal(typeof claims?.nonce, "string");
  assert.equal(tokens.token_type, "bearer");
  assert.ok(tokens.refresh_token);
});

test("rejects an expired ID token", async () => {
  const callbackUrl = await issueAuthorizationCallback({
    exp: Math.floor(Date.now() / 1000) - 60,
  });

  await assert.rejects(() => completeCallback(callbackUrl));
});

test("rejects an ID token with a mismatched nonce", async () => {
  const callbackUrl = await issueAuthorizationCallback({
    nonce: "attacker-controlled-nonce",
  });

  await assert.rejects(() => completeCallback(callbackUrl));
});

test("rejects an ID token with a mismatched issuer", async () => {
  const callbackUrl = await issueAuthorizationCallback({
    issuer: `${issuer}/unexpected`,
  });

  await assert.rejects(() => completeCallback(callbackUrl));
});

test("rejects an ID token for a different audience", async () => {
  const callbackUrl = await issueAuthorizationCallback({
    audience: "another-client",
  });

  await assert.rejects(() => completeCallback(callbackUrl));
});

test("rejects an ID token with an invalid signature", async () => {
  const callbackUrl = await issueAuthorizationCallback({
    badSignature: true,
  });

  await assert.rejects(() => completeCallback(callbackUrl));
});

test("consumes callback transaction state exactly once", async () => {
  const { callbackUrl } = await performAuthorizationCodeFlow();

  await assert.rejects(
    () => completeCallback(callbackUrl),
    /Unknown or replayed authorization state/,
  );
});

test("rejects concurrent reuse of one callback transaction", async () => {
  const callbackUrl = await issueAuthorizationCallback();
  const results = await Promise.allSettled([
    completeCallback(callbackUrl),
    completeCallback(callbackUrl),
  ]);

  assert.equal(
    results.filter((result) => result.status === "fulfilled").length,
    1,
  );
  const rejected = results.find((result) => result.status === "rejected");
  assert.ok(rejected && rejected.status === "rejected");
  assert.match(
    String(rejected.reason),
    /Unknown or replayed authorization state/,
  );
});

test("rotates refresh tokens and rejects reuse of the old token", async () => {
  const { tokens } = await performAuthorizationCodeFlow();
  const originalRefreshToken = tokens.refresh_token;
  assert.ok(originalRefreshToken);

  const refreshed = await oidc.refreshTokenGrant(
    configuration,
    originalRefreshToken,
  );

  assert.ok(refreshed.access_token);
  assert.ok(refreshed.refresh_token);
  assert.notEqual(refreshed.refresh_token, originalRefreshToken);

  await assert.rejects(() =>
    oidc.refreshTokenGrant(configuration, originalRefreshToken),
  );
});
