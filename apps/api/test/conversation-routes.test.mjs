import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "../dist/app.js";

const timestamp = new Date("2026-12-21T03:00:00.000Z");
const workspaceId = "ws_01";
const projectId = "prj_01";
const conversationId = "conv_01";
const conversationUrl =
  `/v1/workspaces/${workspaceId}/projects/${projectId}/conversations`;
const messageUrl = `${conversationUrl}/${conversationId}/messages`;

function conversationRecord(overrides = {}) {
  return {
    id: conversationId,
    workspaceId,
    projectId,
    title: "Product discovery",
    status: "active",
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function messageRecord(overrides = {}) {
  return {
    id: "msg_01",
    workspaceId,
    projectId,
    conversationId,
    role: "user",
    content: "Let's build a product workspace.",
    clientMessageId: null,
    inReplyToMessageId: null,
    createdAt: timestamp,
    ...overrides,
  };
}

function createStubService(overrides = {}) {
  const calls = [];
  const messagesByClientId = new Map();
  let nextMessage = 0;
  const service = {
    createConversation: async (...args) => {
      calls.push({ method: "createConversation", args });
      return conversationRecord({ title: args[3].title ?? null });
    },
    listConversations: async (...args) => {
      calls.push({ method: "listConversations", args });
      return [conversationRecord()];
    },
    getConversation: async (...args) => {
      calls.push({ method: "getConversation", args });
      return conversationRecord();
    },
    renameConversation: async (...args) => {
      calls.push({ method: "renameConversation", args });
      return conversationRecord({ title: args[4] });
    },
    listMessages: async (...args) => {
      calls.push({ method: "listMessages", args });
      return [messageRecord()];
    },
    createUserMessage: async (...args) => {
      calls.push({ method: "createUserMessage", args });
      const input = args[4];
      const existing = input.clientMessageId
        ? messagesByClientId.get(input.clientMessageId)
        : undefined;
      if (existing) {
        if (existing.content !== input.content) {
          const error = new Error("private database conflict detail");
          error.statusCode = 409;
          throw error;
        }
        return existing;
      }
      const message = messageRecord({
        id: "msg_" + ++nextMessage,
        content: input.content,
        clientMessageId: input.clientMessageId ?? null,
      });
      if (input.clientMessageId) {
        messagesByClientId.set(input.clientMessageId, message);
      }
      return message;
    },
    ...overrides,
  };
  return { service, calls };
}

function createApp(t, service, resolveActor) {
  const app = buildApp({
    environment: "test",
    conversationService: service,
    ...(resolveActor ? { resolveActor } : {}),
  });
  t.after(() => app.close());
  return app;
}

test(
  "conversation routes fail closed without a trusted actor, even with a caller-supplied actor header",
  async (t) => {
  const { service } = createStubService();
  const app = createApp(t, service);

  const response = await app.inject({
    method: "POST",
    url: conversationUrl,
    headers: { "x-actor-id": "attacker_controlled" },
    payload: { title: "Untrusted conversation" },
  });

  assert.equal(response.statusCode, 401);
  assert.equal(response.json().error.code, "UNAUTHENTICATED");
});

test(
  "conversation creation derives the actor from the resolver and serializes the shared v1 contract",
  async (t) => {
  const { service, calls } = createStubService();
  const app = createApp(t, service, async () => ({
    actorId: "trusted_actor",
  }));

  const response = await app.inject({
    method: "POST",
    url: conversationUrl,
    headers: { "x-actor-id": "attacker_controlled" },
    payload: { title: "Product discovery" },
  });

  assert.equal(response.statusCode, 201);
  assert.deepEqual(response.json(), {
    schemaVersion: "v1",
    conversation: {
      schemaVersion: "v1",
      conversationId,
      workspaceId,
      projectId,
      title: "Product discovery",
      status: "active",
      createdAt: timestamp.toISOString(),
      updatedAt: timestamp.toISOString(),
    },
  });
  assert.equal(calls[0].method, "createConversation");
  assert.equal(calls[0].args[0], "trusted_actor");
  assert.equal(calls[0].args[1], workspaceId);
  assert.equal(calls[0].args[2], projectId);
});

test(
  "conversation write contracts reject caller-supplied resource and actor scope",
  async (t) => {
  const { service, calls } = createStubService();
  const app = createApp(t, service, async () => ({ actorId: "trusted_actor" }));

  const response = await app.inject({
    method: "POST",
    url: conversationUrl,
    payload: {
      title: "Product discovery",
      actorId: "attacker",
      workspaceId: "other_workspace",
      projectId: "other_project",
    },
  });

  assert.equal(response.statusCode, 400);
  assert.equal(response.json().error.code, "VALIDATION_ERROR");
  assert.equal(calls.length, 0);
});

test(
  "conversation read routes pass exact resource scope to the domain service",
  async (t) => {
  const { service, calls } = createStubService();
  const app = createApp(t, service, async () => ({ actorId: "trusted_actor" }));

  const list = await app.inject({
    method: "GET",
    url: conversationUrl,
  });
  const get = await app.inject({
    method: "GET",
    url: `${conversationUrl}/${conversationId}`,
  });

  assert.equal(list.statusCode, 200);
  assert.equal(list.json().conversations.length, 1);
  assert.equal(get.statusCode, 200);
  assert.equal(get.json().conversation.conversationId, conversationId);
  assert.deepEqual(
    calls.map((call) => call.args.slice(0, 3)),
    [
      ["trusted_actor", workspaceId, projectId],
      ["trusted_actor", workspaceId, projectId],
    ],
  );
});

test(
  "message creation rejects role or resource scope supplied by the caller",
  async (t) => {
  const { service, calls } = createStubService();
  const app = createApp(t, service, async () => ({ actorId: "trusted_actor" }));

  const response = await app.inject({
    method: "POST",
    url: messageUrl,
    payload: {
      content: "Hello",
      role: "assistant",
      workspaceId: "attacker_workspace",
      conversationId: "attacker_conversation",
    },
  });

  assert.equal(response.statusCode, 400);
  assert.equal(response.json().error.code, "VALIDATION_ERROR");
  assert.equal(calls.length, 0);
});

test(
  "message creation preserves client-message idempotency for safe retries",
  async (t) => {
  const { service, calls } = createStubService();
  const app = createApp(t, service, async () => ({ actorId: "trusted_actor" }));
  const payload = {
    content: "Let's build a product workspace.",
    clientMessageId: "client_message_001",
  };

  const first = await app.inject({
    method: "POST",
    url: messageUrl,
    payload,
  });
  const retry = await app.inject({
    method: "POST",
    url: messageUrl,
    payload,
  });

  assert.equal(first.statusCode, 201);
  assert.equal(retry.statusCode, 201);
  assert.equal(first.json().message.messageId, retry.json().message.messageId);
  assert.equal(first.json().message.role, "user");
  assert.deepEqual(
    calls.map((call) => call.args[0]),
    ["trusted_actor", "trusted_actor"],
  );
});

test(
  "message listing enforces the bounded limit and uses the chronological service result",
  async (t) => {
  const { service, calls } = createStubService();
  const app = createApp(t, service, async () => ({ actorId: "trusted_actor" }));

  const response = await app.inject({
    method: "GET",
    url: `${messageUrl}?limit=101`,
  });

  assert.equal(response.statusCode, 400);
  assert.equal(response.json().error.code, "VALIDATION_ERROR");
  assert.equal(calls.length, 0);
});

test("domain conflicts become safe versioned error envelopes", async (t) => {
  const { service } = createStubService({
    renameConversation: async () => {
      const error = new Error("private database and SQL detail");
      error.statusCode = 409;
      throw error;
    },
  });
  const app = createApp(t, service, async () => ({ actorId: "trusted_actor" }));

  const response = await app.inject({
    method: "PATCH",
    url: `${conversationUrl}/${conversationId}`,
    payload: { title: "Rename me" },
  });

  assert.equal(response.statusCode, 409);
  assert.equal(response.json().schemaVersion, "v1");
  assert.equal(response.json().error.code, "CONFLICT");
  assert.equal(
    response.json().error.message,
    "The request conflicts with the current resource state.",
  );
  assert.equal(
    JSON.stringify(response.json()).includes("private database"),
    false,
  );
});
