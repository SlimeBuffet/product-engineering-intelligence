import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "../dist/app.js";

function stubWorkspaceService() {
  return {
    listWorkspaces: async (actorId) => [
      {
        id: "ws_01",
        name: `Workspace for ${actorId}`,
        slug: "workspace-one",
        status: "active",
        createdAt: new Date("2026-12-20T05:00:00.000Z"),
        updatedAt: new Date("2026-12-20T05:00:00.000Z"),
      },
    ],
  };
}

test("production workspace routes refuse to start without the OIDC authentication adapter", () => {
  assert.throws(
    () =>
      buildApp({
        environment: "production",
        logger: false,
        workspaceProjectService: stubWorkspaceService(),
      }),
    /OIDC authentication adapter is required/,
  );
});

test("production workspace routes reject custom actor resolvers even when an OIDC adapter is configured", () => {
  assert.throws(
    () =>
      buildApp({
        environment: "production",
        logger: false,
        workspaceProjectService: stubWorkspaceService(),
        authAdapter: { authenticate: async () => null },
        resolveActor: async () => ({ actorId: "unverified_actor" }),
      }),
    /Custom actor resolvers are not allowed/,
  );
});

test("workspace routes fail closed without an authenticated actor", async (t) => {
  const app = buildApp({
    environment: "test",
    workspaceProjectService: stubWorkspaceService(),
  });
  t.after(() => app.close());

  const response = await app.inject({
    method: "GET",
    url: "/v1/workspaces",
    headers: { "x-actor-id": "attacker-controlled" },
  });

  assert.equal(response.statusCode, 401);
  assert.equal(response.json().error.code, "UNAUTHENTICATED");
});

test("workspace route derives actor only from the injected authentication resolver", async (t) => {
  const app = buildApp({
    environment: "test",
    workspaceProjectService: stubWorkspaceService(),
    resolveActor: async () => ({ actorId: "trusted_actor" }),
  });
  t.after(() => app.close());

  const response = await app.inject({
    method: "GET",
    url: "/v1/workspaces",
    headers: { "x-actor-id": "spoofed_actor" },
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json().workspaces[0], {
    schemaVersion: "v1",
    workspaceId: "ws_01",
    name: "Workspace for trusted_actor",
    slug: "workspace-one",
    status: "active",
    createdAt: "2026-12-20T05:00:00.000Z",
    updatedAt: "2026-12-20T05:00:00.000Z",
  });
});

test("workspace API schema rejects unknown mutation fields", async (t) => {
  const app = buildApp({
    environment: "test",
    workspaceProjectService: stubWorkspaceService(),
    resolveActor: async () => ({ actorId: "trusted_actor" }),
  });
  t.after(() => app.close());

  const response = await app.inject({
    method: "POST",
    url: "/v1/workspaces",
    payload: {
      name: "Workspace One",
      slug: "workspace-one",
      ownerActorId: "attacker-controlled",
    },
  });

  assert.equal(response.statusCode, 400);
  assert.equal(response.json().error.code, "VALIDATION_ERROR");
});

test("workspace routes authenticate through the configured adapter and ignore caller-supplied actor headers", async (t) => {
  const app = buildApp({
    environment: "test",
    workspaceProjectService: stubWorkspaceService(),
    authAdapter: {
      authenticate: async ({ authorizationHeader }) =>
        authorizationHeader === "Bearer valid-test-token"
          ? {
              actorId: "act_authenticated_identity",
              issuer: "https://identity.example/issuer",
              subject: "external-subject",
              scopes: ["workspace:read"],
              issuedAt: 1_800_000_000,
              expiresAt: 1_800_000_300,
            }
          : null,
    },
  });
  t.after(() => app.close());

  const denied = await app.inject({
    method: "GET",
    url: "/v1/workspaces",
    headers: {
      authorization: "Bearer invalid-token",
      "x-actor-id": "attacker",
    },
  });
  assert.equal(denied.statusCode, 401);

  const accepted = await app.inject({
    method: "GET",
    url: "/v1/workspaces",
    headers: {
      authorization: "Bearer valid-test-token",
      "x-actor-id": "attacker",
    },
  });
  assert.equal(accepted.statusCode, 200);
  assert.equal(
    accepted.json().workspaces[0].name,
    "Workspace for act_authenticated_identity",
  );
});

test("workspace routes return a safe service-unavailable response when the identity provider cannot be reached", async (t) => {
  const app = buildApp({
    environment: "test",
    workspaceProjectService: stubWorkspaceService(),
    authAdapter: {
      authenticate: async () => {
        const error = new Error(
          "private upstream URL and response must not leak",
        );
        error.statusCode = 503;
        throw error;
      },
    },
  });
  t.after(() => app.close());

  const response = await app.inject({
    method: "GET",
    url: "/v1/workspaces",
    headers: { authorization: "Bearer a.valid-shaped.token" },
  });

  assert.equal(response.statusCode, 503);
  assert.equal(response.json().error.code, "SERVICE_UNAVAILABLE");
  assert.equal(
    response.json().error.message,
    "The service is temporarily unavailable.",
  );
  assert.equal(
    JSON.stringify(response.json()).includes("private upstream"),
    false,
  );
});
