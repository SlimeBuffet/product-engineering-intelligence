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
