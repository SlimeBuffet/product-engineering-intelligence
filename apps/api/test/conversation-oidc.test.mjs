import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";

import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { OidcJwtAuthAdapter } from "@pei/auth";

import { buildApp } from "../dist/app.js";

const conversationUrl = "/v1/workspaces/ws_01/projects/prj_01/conversations";
const audience = "pei-api";

async function startJwksServer(publicJwk) {
  const server = createServer((request, response) => {
    if (request.url !== "/jwks") {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      "content-type": "application/json",
      "cache-control": "public, max-age=60",
    });
    response.end(JSON.stringify({ keys: [publicJwk] }));
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return {
    server,
    issuer: `http://127.0.0.1:${address.port}/issuer`,
    jwksUrl: `http://127.0.0.1:${address.port}/jwks`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

async function makeAccessToken(privateKey, kid, issuer, tokenIssuer = issuer) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    client_id: "pei-test-client",
    scope: "workspace:read conversation:write",
  })
    .setProtectedHeader({ alg: "RS256", kid, typ: "at+jwt" })
    .setIssuer(tokenIssuer)
    .setAudience(audience)
    .setSubject("oidc-user-42")
    .setIssuedAt(now)
    .setJti("pei-api-test-token")
    .setExpirationTime(now + 300)
    .sign(privateKey);
}

function conversationService(calls) {
  return {
    listConversations: async (...args) => {
      calls.push(args);
      return [];
    },
  };
}

test("OIDC bearer token resolves a trusted conversation actor and ignores spoofed actor headers", async (t) => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const publicJwk = await exportJWK(publicKey);
  const kid = "api-oidc-test-key";
  Object.assign(publicJwk, { kid, use: "sig", alg: "RS256" });
  const jwks = await startJwksServer(publicJwk);
  const adapter = new OidcJwtAuthAdapter({
    issuer: jwks.issuer,
    audience,
    jwksUrl: jwks.jwksUrl,
    allowInsecureLoopback: true,
  });
  const calls = [];
  const workspaceActorIds = [];
  const app = buildApp({
    environment: "test",
    logger: false,
    metricsEnabled: false,
    workspaceProjectService: {
      listWorkspaces: async (actorId) => {
        workspaceActorIds.push(actorId);
        return [];
      },
    },
    conversationService: conversationService(calls),
    authAdapter: adapter,
  });
  t.after(async () => {
    await app.close();
    await jwks.close();
  });

  const token = await makeAccessToken(privateKey, kid, jwks.issuer);
  const headers = {
    authorization: `Bearer ${token}`,
    "x-actor-id": "spoofed_actor",
  };
  const workspaceResponse = await app.inject({
    method: "GET",
    url: "/v1/workspaces",
    headers,
  });
  const response = await app.inject({
    method: "GET",
    url: conversationUrl,
    headers,
  });
  assert.equal(workspaceResponse.statusCode, 200);
  assert.deepEqual(workspaceResponse.json().workspaces, []);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json().conversations, []);
  assert.equal(workspaceActorIds.length, 1);
  assert.equal(calls.length, 1);
  assert.match(workspaceActorIds[0], /^act_[a-f0-9]{64}$/);
  assert.equal(workspaceActorIds[0], calls[0][0]);
  assert.notEqual(calls[0][0], "spoofed_actor");
});

test("missing and invalid OIDC credentials are rejected before domain execution", async (t) => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const publicJwk = await exportJWK(publicKey);
  const kid = "api-oidc-negative-key";
  Object.assign(publicJwk, { kid, use: "sig", alg: "RS256" });
  const jwks = await startJwksServer(publicJwk);
  const adapter = new OidcJwtAuthAdapter({
    issuer: jwks.issuer,
    audience,
    jwksUrl: jwks.jwksUrl,
    allowInsecureLoopback: true,
  });
  const calls = [];
  const app = buildApp({
    environment: "test",
    logger: false,
    metricsEnabled: false,
    conversationService: conversationService(calls),
    authAdapter: adapter,
  });
  t.after(async () => {
    await app.close();
    await jwks.close();
  });

  const missing = await app.inject({
    method: "GET",
    url: conversationUrl,
  });
  const wrongIssuerToken = await makeAccessToken(
    privateKey,
    kid,
    jwks.issuer,
    "http://127.0.0.1:1/untrusted-issuer",
  );
  const invalid = await app.inject({
    method: "GET",
    url: conversationUrl,
    headers: { authorization: `Bearer ${wrongIssuerToken}` },
  });
  assert.equal(missing.statusCode, 401);
  assert.equal(missing.json().error.code, "UNAUTHENTICATED");
  assert.equal(invalid.statusCode, 401);
  assert.equal(invalid.json().error.code, "UNAUTHENTICATED");
  assert.equal(calls.length, 0);
});

test("JWKS outages return a sanitized service-unavailable response", async (t) => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const publicJwk = await exportJWK(publicKey);
  const kid = "api-oidc-outage-key";
  Object.assign(publicJwk, { kid, use: "sig", alg: "RS256" });

  const unreachableServer = createServer();
  await new Promise((resolve, reject) => {
    unreachableServer.once("error", reject);
    unreachableServer.listen(0, "127.0.0.1", resolve);
  });
  const address = unreachableServer.address();
  assert.ok(address && typeof address === "object");
  const jwksUrl = `http://127.0.0.1:${address.port}/jwks`;
  const issuer = `http://127.0.0.1:${address.port}/issuer`;
  await new Promise((resolve, reject) => {
    unreachableServer.close((error) => (error ? reject(error) : resolve()));
  });

  const adapter = new OidcJwtAuthAdapter({
    issuer,
    audience,
    jwksUrl,
    jwksTimeoutMs: 500,
    allowInsecureLoopback: true,
  });
  const app = buildApp({
    environment: "test",
    logger: false,
    metricsEnabled: false,
    conversationService: conversationService([]),
    authAdapter: adapter,
  });
  t.after(() => app.close());

  const token = await makeAccessToken(privateKey, kid, issuer);
  const response = await app.inject({
    method: "GET",
    url: conversationUrl,
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(response.statusCode, 503);
  assert.equal(response.json().error.code, "SERVICE_UNAVAILABLE");
  assert.equal(
    response.json().error.message,
    "The service is temporarily unavailable.",
  );
  assert.equal(JSON.stringify(response.json()).includes(jwksUrl), false);
});
