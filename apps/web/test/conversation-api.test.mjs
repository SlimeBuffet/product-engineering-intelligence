import assert from "node:assert/strict";
import test from "node:test";

import {
  ConversationApiError,
  createConversationApiClient,
} from "../src/server/conversation-api-core.mjs";

function jsonResponse(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...headers,
    },
  });
}

const identifiers = {
  workspaceId: "ws_demo",
  projectId: "prj_demo",
  conversationId: "conv_demo",
};

test("constructs only the six allowlisted conversation API operations", async () => {
  const calls = [];
  const client = createConversationApiClient({
    apiBaseUrl: "https://api.example.test",
    environment: "production",
    getAccessToken: async () => "server-held-access-token",
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      const target = new URL(String(url));
      if (target.pathname.endsWith("/messages")) {
        return jsonResponse(200, {
          schemaVersion: "v1",
          messages: [],
          pagination: { hasMore: false, nextCursor: null },
        });
      }
      if (target.pathname.endsWith("/conversations") && init.method === "GET") {
        return jsonResponse(200, { schemaVersion: "v1", conversations: [] });
      }
      return jsonResponse(200, {
        schemaVersion: "v1",
        conversation: { conversationId: "conv_demo" },
      });
    },
  });

  await client.listConversations({
    workspaceId: "ws_demo",
    projectId: "prj_demo",
  });
  await client.createConversation({
    workspaceId: "ws_demo",
    projectId: "prj_demo",
    title: "Brief",
  });
  await client.getConversation(identifiers);
  await client.renameConversation({ ...identifiers, title: "Renamed" });
  await client.listMessages(identifiers);
  await client.listMessages({
    ...identifiers,
    limit: 20,
    before: "opaque_cursor",
  });

  assert.equal(calls.length, 6);
  assert.deepEqual(
    calls.map((call) => call.init.method),
    ["GET", "POST", "GET", "PATCH", "GET", "GET"],
  );
  assert.ok(
    calls.every(
      (call) => new URL(call.url).origin === "https://api.example.test",
    ),
  );
  assert.ok(
    calls.every(
      (call) =>
        call.init.redirect === "manual" &&
        call.init.credentials === "omit" &&
        call.init.cache === "no-store",
    ),
  );
  assert.ok(
    calls.every(
      (call) =>
        call.init.headers.authorization === "Bearer server-held-access-token",
    ),
  );
  assert.ok(calls.every((call) => !("cookie" in call.init.headers)));
  assert.equal(
    new URL(calls[5].url).searchParams.get("before"),
    "opaque_cursor",
  );
  assert.equal(new URL(calls[5].url).searchParams.get("limit"), "20");
});

test("appends only a user message payload and never forwards caller authority fields", async () => {
  let call;
  const client = createConversationApiClient({
    apiBaseUrl: "https://api.example.test",
    environment: "production",
    getAccessToken: async () => "token",
    fetchImpl: async (url, init) => {
      call = { url: String(url), init };
      return jsonResponse(201, {
        schemaVersion: "v1",
        message: { role: "user" },
      });
    },
  });

  await client.appendUserMessage({
    ...identifiers,
    content: "Hello",
    clientMessageId: "msg_retry_1",
  });
  assert.equal(call.init.method, "POST");
  assert.deepEqual(JSON.parse(call.init.body), {
    content: "Hello",
    clientMessageId: "msg_retry_1",
  });
  assert.equal(call.init.headers.authorization, "Bearer token");
});

test("returns a safe 401 when the server session resolver has no access token", async () => {
  let requests = 0;
  const client = createConversationApiClient({
    apiBaseUrl: "https://api.example.test",
    environment: "production",
    getAccessToken: async () => null,
    fetchImpl: async () => {
      requests += 1;
      throw new Error("must not call");
    },
  });
  const result = await client.listConversations({
    workspaceId: "ws_demo",
    projectId: "prj_demo",
  });
  assert.equal(result.status, 401);
  assert.equal(result.body.error.code, "UNAUTHENTICATED");
  assert.equal(requests, 0);
});

test("normalizes server session resolver failures without exposing internal errors", async () => {
  const client = createConversationApiClient({
    apiBaseUrl: "https://api.example.test",
    environment: "production",
    getAccessToken: async () => {
      throw new Error("vault://private/path secret material");
    },
    fetchImpl: async () => {
      throw new Error("must not call upstream");
    },
  });

  await assert.rejects(
    client.listConversations({
      workspaceId: "ws_demo",
      projectId: "prj_demo",
    }),
    (error) =>
      error instanceof ConversationApiError &&
      error.status === 503 &&
      !error.message.includes("vault://private/path"),
  );
});

test("rejects non-HTTPS, non-loopback HTTP, path-bearing and credential-bearing API origins", () => {
  const options = {
    getAccessToken: async () => "token",
    fetchImpl: async () =>
      jsonResponse(200, { schemaVersion: "v1", conversations: [] }),
  };
  assert.throws(
    () =>
      createConversationApiClient({
        ...options,
        apiBaseUrl: "http://api.example.test",
        environment: "production",
      }),
    TypeError,
  );
  assert.throws(
    () =>
      createConversationApiClient({
        ...options,
        apiBaseUrl: "https://api.example.test/base",
      }),
    TypeError,
  );
  assert.throws(
    () =>
      createConversationApiClient({
        ...options,
        apiBaseUrl: "https://user:pass@api.example.test",
      }),
    TypeError,
  );
  assert.throws(
    () =>
      createConversationApiClient({
        ...options,
        apiBaseUrl: "http://127.0.0.1:3001",
        environment: "production",
      }),
    TypeError,
  );
  assert.doesNotThrow(() =>
    createConversationApiClient({
      ...options,
      apiBaseUrl: "http://127.0.0.1:3001",
      environment: "development",
    }),
  );
});

test("rejects caller-controlled paths, unsupported fields and invalid cursors before fetch", () => {
  let requests = 0;
  const client = createConversationApiClient({
    apiBaseUrl: "https://api.example.test",
    environment: "production",
    getAccessToken: async () => "token",
    fetchImpl: async () => {
      requests += 1;
      return jsonResponse(200, { schemaVersion: "v1", conversations: [] });
    },
  });

  assert.throws(
    () =>
      client.listConversations({
        workspaceId: "ws_demo",
        projectId: "prj_demo",
        path: "/admin",
      }),
    TypeError,
  );
  assert.throws(
    () => client.listMessages({ ...identifiers, before: "invalid.cursor" }),
    TypeError,
  );
  assert.throws(
    () =>
      client.appendUserMessage({
        ...identifiers,
        content: "x",
        actorId: "root",
      }),
    TypeError,
  );
  assert.equal(requests, 0);
});

test("refuses upstream redirects and never follows them", async () => {
  let options;
  const client = createConversationApiClient({
    apiBaseUrl: "https://api.example.test",
    environment: "production",
    getAccessToken: async () => "token",
    fetchImpl: async (_url, init) => {
      options = init;
      return new Response(null, {
        status: 302,
        headers: { location: "https://attacker.example" },
      });
    },
  });

  await assert.rejects(
    client.listConversations({
      workspaceId: "ws_demo",
      projectId: "prj_demo",
    }),
    (error) => error instanceof ConversationApiError && error.status === 502,
  );
  assert.equal(options.redirect, "manual");
});

test("sanitizes malformed upstream errors and network failures", async () => {
  const badEnvelope = createConversationApiClient({
    apiBaseUrl: "https://api.example.test",
    environment: "production",
    getAccessToken: async () => "token",
    fetchImpl: async () =>
      jsonResponse(500, { stack: "secret", message: "database password" }),
  });
  const result = await badEnvelope.listConversations({
    workspaceId: "ws_demo",
    projectId: "prj_demo",
  });
  assert.equal(result.status, 500);
  assert.equal(result.body.error.code, "SERVICE_UNAVAILABLE");
  assert.equal(
    JSON.stringify(result.body).includes("database password"),
    false,
  );

  const offline = createConversationApiClient({
    apiBaseUrl: "https://api.example.test",
    environment: "production",
    getAccessToken: async () => "token",
    fetchImpl: async () => {
      throw new Error("private network detail");
    },
  });
  await assert.rejects(
    offline.listConversations({
      workspaceId: "ws_demo",
      projectId: "prj_demo",
    }),
    (error) =>
      error instanceof ConversationApiError &&
      error.status === 503 &&
      !error.message.includes("private network"),
  );
});
