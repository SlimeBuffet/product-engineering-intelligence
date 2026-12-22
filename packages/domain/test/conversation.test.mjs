import assert from "node:assert/strict";
import test from "node:test";

import { ConversationError, ConversationService } from "../dist/index.js";

function createMemoryStore() {
  const workspaces = new Map([["ws_1", { id: "ws_1", status: "active" }]]);
  const memberships = new Map([
    [
      "ws_1:actor_1",
      { workspaceId: "ws_1", actorId: "actor_1", role: "owner" },
    ],
  ]);
  const projects = new Map([
    ["ws_1:prj_1", { id: "prj_1", workspaceId: "ws_1", status: "active" }],
  ]);
  const conversations = new Map();
  const messages = new Map();

  const key = (...parts) => parts.join(":");
  const tx = {
    findMembership: async (workspaceId, actorId) =>
      memberships.get(key(workspaceId, actorId)) ?? null,
    findWorkspace: async (workspaceId) => workspaces.get(workspaceId) ?? null,
    findProject: async (workspaceId, projectId) =>
      projects.get(key(workspaceId, projectId)) ?? null,
    insertConversation: async (input) => {
      const value = { ...input };
      conversations.set(value.id, value);
      return value;
    },
    listConversations: async (workspaceId, projectId) =>
      [...conversations.values()].filter(
        (item) =>
          item.workspaceId === workspaceId && item.projectId === projectId,
      ),
    findConversation: async (workspaceId, projectId, conversationId) => {
      const value = conversations.get(conversationId);
      return value &&
        value.workspaceId === workspaceId &&
        value.projectId === projectId
        ? value
        : null;
    },
    updateConversation: async (
      workspaceId,
      projectId,
      conversationId,
      input,
    ) => {
      const value = await tx.findConversation(
        workspaceId,
        projectId,
        conversationId,
      );
      if (!value) return null;
      const updated = { ...value, ...input };
      conversations.set(conversationId, updated);
      return updated;
    },
    findMessageByClientId: async (
      workspaceId,
      projectId,
      conversationId,
      clientMessageId,
    ) =>
      [...messages.values()].find(
        (item) =>
          item.workspaceId === workspaceId &&
          item.projectId === projectId &&
          item.conversationId === conversationId &&
          item.clientMessageId === clientMessageId,
      ) ?? null,
    insertMessage: async (input) => {
      const value = { ...input };
      messages.set(value.id, value);
      return value;
    },
    findMessageCursor: async (
      workspaceId,
      projectId,
      conversationId,
      messageId,
    ) => {
      const message = messages.get(messageId);
      return message &&
        message.workspaceId === workspaceId &&
        message.projectId === projectId &&
        message.conversationId === conversationId
        ? { id: message.id }
        : null;
    },
    listMessages: async (
      workspaceId,
      projectId,
      conversationId,
      limit,
      beforeMessageId,
    ) => {
      const scoped = [...messages.values()].filter(
        (item) =>
          item.workspaceId === workspaceId &&
          item.projectId === projectId &&
          item.conversationId === conversationId,
      );
      const anchor = beforeMessageId
        ? scoped.find((item) => item.id === beforeMessageId)
        : undefined;
      const compare = (left, right) =>
        left.createdAt.getTime() - right.createdAt.getTime() ||
        left.id.localeCompare(right.id);
      const eligible = scoped
        .filter((item) => !anchor || compare(item, anchor) < 0)
        .sort((left, right) => compare(right, left));
      const hasMore = eligible.length > limit;
      return {
        messages: eligible.slice(0, limit).reverse(),
        hasMore,
      };
    },
  };

  return {
    store: { transaction: (operation) => operation(tx) },
    workspaces,
    memberships,
    projects,
    conversations,
    messages,
  };
}

function createService() {
  const memory = createMemoryStore();
  let sequence = 0;
  let clock = 0;
  const service = new ConversationService(memory.store, {
    now: () => new Date(Date.UTC(2026, 11, 21, 0, 0, clock++)),
    createId: (prefix) => prefix + "_" + ++sequence,
  });
  return { memory, service };
}

test("creates and lists conversations within an authorized workspace project", async () => {
  const { service } = createService();
  const conversation = await service.createConversation(
    "actor_1",
    "ws_1",
    "prj_1",
    { title: "  Product discovery  " },
  );

  assert.equal(conversation.id, "conv_1");
  assert.equal(conversation.title, "Product discovery");
  assert.equal(conversation.status, "active");
  assert.deepEqual(
    (await service.listConversations("actor_1", "ws_1", "prj_1")).map(
      (item) => item.id,
    ),
    ["conv_1"],
  );
});

test("workspace membership and exact project scope are required", async () => {
  const { service, memory } = createService();
  const conversation = await service.createConversation(
    "actor_1",
    "ws_1",
    "prj_1",
  );

  await assert.rejects(
    service.createConversation("actor_2", "ws_1", "prj_1"),
    (error) => error instanceof ConversationError && error.statusCode === 404,
  );
  await assert.rejects(
    service.getConversation("actor_1", "ws_1", "prj_other", conversation.id),
    (error) => error instanceof ConversationError && error.statusCode === 404,
  );
  memory.projects.set("ws_2:prj_1", {
    id: "prj_1",
    workspaceId: "ws_2",
    status: "active",
  });
  await assert.rejects(
    service.createConversation("actor_1", "ws_2", "prj_1"),
    (error) => error instanceof ConversationError && error.statusCode === 404,
  );
});

test("rejects suspended workspaces and archived projects for new conversations", async () => {
  const { service, memory } = createService();
  memory.workspaces.set("ws_1", { id: "ws_1", status: "suspended" });
  await assert.rejects(
    service.createConversation("actor_1", "ws_1", "prj_1"),
    (error) => error instanceof ConversationError && error.statusCode === 404,
  );

  memory.workspaces.set("ws_1", { id: "ws_1", status: "active" });
  memory.projects.set("ws_1:prj_1", {
    id: "prj_1",
    workspaceId: "ws_1",
    status: "archived",
  });
  await assert.rejects(
    service.createConversation("actor_1", "ws_1", "prj_1"),
    (error) => error instanceof ConversationError && error.statusCode === 409,
  );
});

test("renames active conversations and rejects blank titles", async () => {
  const { service } = createService();
  const conversation = await service.createConversation(
    "actor_1",
    "ws_1",
    "prj_1",
  );
  const renamed = await service.renameConversation(
    "actor_1",
    "ws_1",
    "prj_1",
    conversation.id,
    "  New title  ",
  );

  assert.equal(renamed.title, "New title");
  await assert.rejects(
    service.renameConversation(
      "actor_1",
      "ws_1",
      "prj_1",
      conversation.id,
      "  ",
    ),
    (error) => error instanceof ConversationError && error.statusCode === 400,
  );
});

test("client message retries are idempotent and cannot change the original content", async () => {
  const { service, memory } = createService();
  const conversation = await service.createConversation(
    "actor_1",
    "ws_1",
    "prj_1",
  );
  const first = await service.createUserMessage(
    "actor_1",
    "ws_1",
    "prj_1",
    conversation.id,
    { content: "Hello", clientMessageId: "client_1" },
  );
  const retry = await service.createUserMessage(
    "actor_1",
    "ws_1",
    "prj_1",
    conversation.id,
    { content: "Hello", clientMessageId: "client_1" },
  );

  assert.equal(first.id, retry.id);
  assert.equal(first.role, "user");
  assert.equal(memory.messages.size, 1);
  await assert.rejects(
    service.createUserMessage("actor_1", "ws_1", "prj_1", conversation.id, {
      content: "Different content",
      clientMessageId: "client_1",
    }),
    (error) => error instanceof ConversationError && error.statusCode === 409,
  );
});

test("rejects blank, oversized, and invalid message content or idempotency keys", async () => {
  const { service } = createService();
  const conversation = await service.createConversation(
    "actor_1",
    "ws_1",
    "prj_1",
  );

  await assert.rejects(
    service.createUserMessage("actor_1", "ws_1", "prj_1", conversation.id, {
      content: "   ",
    }),
    (error) => error instanceof ConversationError && error.statusCode === 400,
  );
  await assert.rejects(
    service.createUserMessage("actor_1", "ws_1", "prj_1", conversation.id, {
      content: "x".repeat(40_001),
    }),
    (error) => error instanceof ConversationError && error.statusCode === 400,
  );
  await assert.rejects(
    service.createUserMessage("actor_1", "ws_1", "prj_1", conversation.id, {
      content: "Valid",
      clientMessageId: "not valid",
    }),
    (error) => error instanceof ConversationError && error.statusCode === 400,
  );
});

test("archived conversations remain readable, replay idempotent messages, and reject new writes", async () => {
  const { service, memory } = createService();
  const conversation = await service.createConversation(
    "actor_1",
    "ws_1",
    "prj_1",
  );
  const original = await service.createUserMessage(
    "actor_1",
    "ws_1",
    "prj_1",
    conversation.id,
    {
      content: "Submitted before archive",
      clientMessageId: "client_before_archive",
    },
  );

  memory.conversations.set(conversation.id, {
    ...conversation,
    status: "archived",
  });

  assert.equal(
    (await service.getConversation("actor_1", "ws_1", "prj_1", conversation.id))
      .status,
    "archived",
  );
  const retry = await service.createUserMessage(
    "actor_1",
    "ws_1",
    "prj_1",
    conversation.id,
    {
      content: "Submitted before archive",
      clientMessageId: "client_before_archive",
    },
  );
  assert.equal(retry.id, original.id);

  await assert.rejects(
    service.createUserMessage("actor_1", "ws_1", "prj_1", conversation.id, {
      content: "A genuinely new message",
    }),
    (error) => error instanceof ConversationError && error.statusCode === 409,
  );
  await assert.rejects(
    service.renameConversation(
      "actor_1",
      "ws_1",
      "prj_1",
      conversation.id,
      "No",
    ),
    (error) => error instanceof ConversationError && error.statusCode === 409,
  );
});

test("archived projects are read-only", async () => {
  const { service, memory } = createService();
  const conversation = await service.createConversation(
    "actor_1",
    "ws_1",
    "prj_1",
  );
  const original = await service.createUserMessage(
    "actor_1",
    "ws_1",
    "prj_1",
    conversation.id,
    {
      content: "Saved before project archive",
      clientMessageId: "client_before_project_archive",
    },
  );

  memory.projects.set("ws_1:prj_1", {
    id: "prj_1",
    workspaceId: "ws_1",
    status: "archived",
  });

  const existingConversation = await service.getConversation(
    "actor_1",
    "ws_1",
    "prj_1",
    conversation.id,
  );
  assert.equal(existingConversation.id, conversation.id);

  const existingMessages = await service.listMessages(
    "actor_1",
    "ws_1",
    "prj_1",
    conversation.id,
  );
  assert.deepEqual(
    existingMessages.messages.map((message) => message.id),
    [original.id],
  );

  const retry = await service.createUserMessage(
    "actor_1",
    "ws_1",
    "prj_1",
    conversation.id,
    {
      content: "Saved before project archive",
      clientMessageId: "client_before_project_archive",
    },
  );
  assert.equal(retry.id, original.id);

  await assert.rejects(
    service.renameConversation(
      "actor_1",
      "ws_1",
      "prj_1",
      conversation.id,
      "Should not be accepted",
    ),
    (error) => error instanceof ConversationError && error.statusCode === 409,
  );
  await assert.rejects(
    service.createUserMessage("actor_1", "ws_1", "prj_1", conversation.id, {
      content: "A new message must be rejected.",
    }),
    (error) => error instanceof ConversationError && error.statusCode === 409,
  );
  assert.equal(memory.messages.size, 1);
});

test(
  "message history starts with the latest page and traverses older pages without gaps or duplicates",
  async () => {
    const { service } = createService();
    const conversation = await service.createConversation(
      "actor_1",
      "ws_1",
      "prj_1",
    );

    for (let index = 0; index < 205; index += 1) {
      await service.createUserMessage(
        "actor_1",
        "ws_1",
        "prj_1",
        conversation.id,
        { content: `Message ${index}` },
      );
    }

    let page = await service.listMessages(
      "actor_1",
      "ws_1",
      "prj_1",
      conversation.id,
      50,
    );
    assert.deepEqual(
      page.messages.map((message) => message.content),
      Array.from({ length: 50 }, (_, index) => `Message ${index + 155}`),
    );
    assert.equal(page.hasMore, true);
    assert.ok(page.nextCursor);

    const traversed = [...page.messages];
    while (page.nextCursor) {
      page = await service.listMessages(
        "actor_1",
        "ws_1",
        "prj_1",
        conversation.id,
        50,
        page.nextCursor,
      );
      traversed.push(...page.messages);
    }

    assert.equal(traversed.length, 205);
    assert.equal(new Set(traversed.map((message) => message.id)).size, 205);
    assert.deepEqual(
      traversed.map((message) => message.content),
      Array.from({ length: 205 }, (_, index) => `Message ${index}`),
    );
    assert.equal(page.hasMore, false);
    assert.equal(page.nextCursor, null);

    await assert.rejects(
      service.listMessages("actor_1", "ws_1", "prj_1", conversation.id, 101),
      (error) => error instanceof ConversationError && error.statusCode === 400,
    );
  },
);
test(
  "cursor tie-breaking is deterministic for messages with identical timestamps",
  async () => {
    const { service, memory } = createService();
    const conversation = await service.createConversation(
      "actor_1",
      "ws_1",
      "prj_1",
    );
    const createdAt = new Date("2026-12-21T00:00:00.000Z");
    for (let index = 0; index < 5; index += 1) {
      const id = `msg_${String(index).padStart(3, "0")}`;
      memory.messages.set(id, {
        id,
        workspaceId: "ws_1",
        projectId: "prj_1",
        conversationId: conversation.id,
        role: "user",
        content: `Equal timestamp ${index}`,
        clientMessageId: null,
        inReplyToMessageId: null,
        createdAt,
      });
    }

    const latest = await service.listMessages(
      "actor_1",
      "ws_1",
      "prj_1",
      conversation.id,
      2,
    );
    assert.deepEqual(latest.messages.map((message) => message.id), [
      "msg_003",
      "msg_004",
    ]);
    assert.equal(latest.hasMore, true);

    const middle = await service.listMessages(
      "actor_1",
      "ws_1",
      "prj_1",
      conversation.id,
      2,
      latest.nextCursor,
    );
    assert.deepEqual(middle.messages.map((message) => message.id), [
      "msg_001",
      "msg_002",
    ]);

    const first = await service.listMessages(
      "actor_1",
      "ws_1",
      "prj_1",
      conversation.id,
      2,
      middle.nextCursor,
    );
    assert.deepEqual(first.messages.map((message) => message.id), ["msg_000"]);
    assert.equal(first.hasMore, false);
    assert.equal(first.nextCursor, null);
  },
);
test(
  "message cursors are rejected when malformed or replayed in another scope",
  async () => {
    const { service, memory } = createService();
    const first = await service.createConversation(
      "actor_1",
      "ws_1",
      "prj_1",
    );
    await service.createUserMessage("actor_1", "ws_1", "prj_1", first.id, {
      content: "Anchor",
    });
    const page = await service.listMessages(
      "actor_1",
      "ws_1",
      "prj_1",
      first.id,
      1,
    );
    assert.ok(page.nextCursor);

    await assert.rejects(
      service.listMessages(
        "actor_1",
        "ws_1",
        "prj_1",
        first.id,
        10,
        "not-a-cursor",
      ),
      (error) => error instanceof ConversationError && error.statusCode === 400,
    );

    memory.workspaces.set("ws_2", { id: "ws_2", status: "active" });
    memory.memberships.set("ws_2:actor_1", {
      workspaceId: "ws_2",
      actorId: "actor_1",
      role: "owner",
    });
    memory.projects.set("ws_2:prj_2", {
      id: "prj_2",
      workspaceId: "ws_2",
      status: "active",
    });
    const second = await service.createConversation(
      "actor_1",
      "ws_2",
      "prj_2",
    );

    await assert.rejects(
      service.listMessages(
        "actor_1",
        "ws_2",
        "prj_2",
        second.id,
        10,
        page.nextCursor,
      ),
      (error) => error instanceof ConversationError && error.statusCode === 400,
    );
  },
);