import assert from "node:assert/strict";
import test from "node:test";

import {
  ConversationError,
  ConversationService,
  WorkspaceProjectService,
} from "@pei/domain";
import {
  closeDatabase,
  conversationMessages,
  createConversationStore,
  createDatabase,
  createWorkspaceProjectStore,
  conversations,
  migrateDatabase,
} from "../dist/index.js";
import { createIsolatedTestDatabase } from "../dist/testing.js";

async function createHarness(t) {
  const isolated = await createIsolatedTestDatabase();
  const connection = createDatabase({
    connectionString: isolated.connectionString,
    poolMax: 3,
  });

  try {
    await migrateDatabase(connection.db);
  } catch (error) {
    await closeDatabase(connection);
    await isolated.destroy();
    throw error;
  }

  t.after(async () => {
    await closeDatabase(connection);
    await isolated.destroy();
  });

  const workspaceService = new WorkspaceProjectService(
    createWorkspaceProjectStore(connection.db),
  );
  const workspace = await workspaceService.createWorkspace("owner_one", {
    name: "Conversation Workspace",
    slug: "conversation-workspace",
  });
  const project = await workspaceService.createProject(
    "owner_one",
    workspace.id,
    {
      name: "Conversation Project",
      slug: "conversation-project",
    },
  );
  const service = new ConversationService(
    createConversationStore(connection.db),
  );

  return { connection, service, workspaceService, workspace, project };
}

function createRacingConversationService(connection) {
  const store = createConversationStore(connection.db);
  let initialLookupCount = 0;
  let releaseInitialLookups;
  const initialLookupsReady = new Promise((resolve) => {
    releaseInitialLookups = resolve;
  });

  return new ConversationService({
    transaction: (operation) =>
      store.transaction((transaction) =>
        operation({
          ...transaction,
          findMessageByClientId: async (...args) => {
            const message = await transaction.findMessageByClientId(...args);
            if (!message && initialLookupCount < 2) {
              initialLookupCount += 1;
              if (initialLookupCount === 2) releaseInitialLookups();
              await initialLookupsReady;
            }
            return message;
          },
        }),
      ),
  });
}

test("persists a conversation, renames it, and stores idempotent user messages", async (t) => {
  const { service, workspace, project } = await createHarness(t);
  const conversation = await service.createConversation(
    "owner_one",
    workspace.id,
    project.id,
    { title: "  Product brief  " },
  );

  assert.equal(conversation.title, "Product brief");
  assert.equal(conversation.status, "active");

  const first = await service.createUserMessage(
    "owner_one",
    workspace.id,
    project.id,
    conversation.id,
    {
      content: "We need a conversational product workspace.",
      clientMessageId: "client_001",
    },
  );
  const retry = await service.createUserMessage(
    "owner_one",
    workspace.id,
    project.id,
    conversation.id,
    {
      content: "We need a conversational product workspace.",
      clientMessageId: "client_001",
    },
  );

  assert.equal(first.id, retry.id);
  assert.equal(first.role, "user");

  const second = await service.createUserMessage(
    "owner_one",
    workspace.id,
    project.id,
    conversation.id,
    { content: "It should preserve the project's decisions." },
  );
  const messages = await service.listMessages(
    "owner_one",
    workspace.id,
    project.id,
    conversation.id,
  );

  assert.deepEqual(
    messages.messages.map((message) => message.id),
    [first.id, second.id],
  );
  assert.deepEqual(
    messages.messages.map((message) => message.content),
    [
      "We need a conversational product workspace.",
      "It should preserve the project's decisions.",
    ],
  );

  const renamed = await service.renameConversation(
    "owner_one",
    workspace.id,
    project.id,
    conversation.id,
    "Product discovery",
  );
  assert.equal(renamed.title, "Product discovery");
});

test("conversation membership and workspace/project scope are enforced", async (t) => {
  const { service, workspaceService, workspace, project } =
    await createHarness(t);
  const otherWorkspace = await workspaceService.createWorkspace("owner_two", {
    name: "Other Workspace",
    slug: "other-workspace",
  });
  const otherProject = await workspaceService.createProject(
    "owner_two",
    otherWorkspace.id,
    {
      name: "Other Project",
      slug: "other-project",
    },
  );
  const conversation = await service.createConversation(
    "owner_one",
    workspace.id,
    project.id,
  );

  await assert.rejects(
    service.getConversation(
      "owner_two",
      workspace.id,
      project.id,
      conversation.id,
    ),
    (error) => error instanceof ConversationError && error.statusCode === 404,
  );
  await assert.rejects(
    service.createConversation("owner_one", otherWorkspace.id, otherProject.id),
    (error) => error instanceof ConversationError && error.statusCode === 404,
  );
  await assert.rejects(
    service.listMessages(
      "owner_one",
      workspace.id,
      otherProject.id,
      conversation.id,
    ),
    (error) => error instanceof ConversationError && error.statusCode === 404,
  );
});

test("database composite foreign keys reject cross-project and cross-conversation records", async (t) => {
  const { connection, workspaceService, workspace, project, service } =
    await createHarness(t);
  const otherWorkspace = await workspaceService.createWorkspace("owner_two", {
    name: "Other Workspace",
    slug: "other-workspace",
  });
  const otherProject = await workspaceService.createProject(
    "owner_two",
    otherWorkspace.id,
    {
      name: "Other Project",
      slug: "other-project",
    },
  );
  const conversation = await service.createConversation(
    "owner_one",
    workspace.id,
    project.id,
  );

  await assert.rejects(
    connection.db.insert(conversations).values({
      id: "conv_wrong_scope",
      workspaceId: otherWorkspace.id,
      projectId: project.id,
      status: "active",
    }),
  );

  await assert.rejects(
    connection.db.insert(conversationMessages).values({
      id: "msg_wrong_scope",
      workspaceId: otherWorkspace.id,
      projectId: otherProject.id,
      conversationId: conversation.id,
      role: "user",
      content: "Wrong conversation scope",
    }),
  );
});

test("database checks reject unsupported roles, blank content, and invalid titles", async (t) => {
  const { connection, service, workspace, project } = await createHarness(t);
  const conversation = await service.createConversation(
    "owner_one",
    workspace.id,
    project.id,
  );

  await assert.rejects(
    connection.db.insert(conversationMessages).values({
      id: "msg_system_role",
      workspaceId: workspace.id,
      projectId: project.id,
      conversationId: conversation.id,
      role: "system",
      content: "Unsupported role",
    }),
  );

  await assert.rejects(
    connection.db.insert(conversationMessages).values({
      id: "msg_blank_content",
      workspaceId: workspace.id,
      projectId: project.id,
      conversationId: conversation.id,
      role: "user",
      content: "   ",
    }),
  );

  await assert.rejects(
    connection.db.insert(conversations).values({
      id: "conv_blank_title",
      workspaceId: workspace.id,
      projectId: project.id,
      title: "   ",
      status: "active",
    }),
  );

  await assert.rejects(
    connection.db.insert(conversationMessages).values({
      id: "msg_tab_newline_content",
      workspaceId: workspace.id,
      projectId: project.id,
      conversationId: conversation.id,
      role: "user",
      content: "\t\n\r",
    }),
  );

  await assert.rejects(
    connection.db.insert(conversations).values({
      id: "conv_tab_newline_title",
      workspaceId: workspace.id,
      projectId: project.id,
      title: "\t\n\r",
      status: "active",
    }),
  );
});

test("archived conversations allow idempotent replay but reject new messages", async (t) => {
  const { connection, service, workspace, project } = await createHarness(t);
  const conversation = await service.createConversation(
    "owner_one",
    workspace.id,
    project.id,
  );
  const input = {
    content: "Submitted before archive",
    clientMessageId: "client_archived_retry",
  };
  const original = await service.createUserMessage(
    "owner_one",
    workspace.id,
    project.id,
    conversation.id,
    input,
  );

  await connection.db.update(conversations).set({ status: "archived" });

  const retry = await service.createUserMessage(
    "owner_one",
    workspace.id,
    project.id,
    conversation.id,
    input,
  );
  assert.equal(retry.id, original.id);

  await assert.rejects(
    service.createUserMessage(
      "owner_one",
      workspace.id,
      project.id,
      conversation.id,
      { content: "A genuinely new message" },
    ),
    (error) => error instanceof ConversationError && error.statusCode === 409,
  );
});

test("archived projects are read-only", async (t) => {
  const { service, workspaceService, workspace, project } =
    await createHarness(t);
  const conversation = await service.createConversation(
    "owner_one",
    workspace.id,
    project.id,
  );
  const input = {
    content: "Message saved before project archive",
    clientMessageId: "client_before_project_archive",
  };
  const original = await service.createUserMessage(
    "owner_one",
    workspace.id,
    project.id,
    conversation.id,
    input,
  );

  await workspaceService.updateProject("owner_one", workspace.id, project.id, {
    status: "archived",
  });

  const existingConversation = await service.getConversation(
    "owner_one",
    workspace.id,
    project.id,
    conversation.id,
  );
  assert.equal(existingConversation.id, conversation.id);

  const existingMessages = await service.listMessages(
    "owner_one",
    workspace.id,
    project.id,
    conversation.id,
  );
  assert.deepEqual(
    existingMessages.messages.map((message) => message.id),
    [original.id],
  );

  const retry = await service.createUserMessage(
    "owner_one",
    workspace.id,
    project.id,
    conversation.id,
    input,
  );
  assert.equal(retry.id, original.id);

  await assert.rejects(
    service.renameConversation(
      "owner_one",
      workspace.id,
      project.id,
      conversation.id,
      "Must not rename an archived project's conversation",
    ),
    (error) => error instanceof ConversationError && error.statusCode === 409,
  );
  await assert.rejects(
    service.createUserMessage(
      "owner_one",
      workspace.id,
      project.id,
      conversation.id,
      { content: "A new message must be rejected." },
    ),
    (error) => error instanceof ConversationError && error.statusCode === 409,
  );

  const afterRejectedWrites = await service.listMessages(
    "owner_one",
    workspace.id,
    project.id,
    conversation.id,
  );
  assert.deepEqual(
    afterRejectedWrites.messages.map((message) => message.id),
    [original.id],
  );
});

test("concurrent retries with the same client message ID persist exactly one message", async (t) => {
  const { connection, workspace, project } = await createHarness(t);
  const setupService = new ConversationService(
    createConversationStore(connection.db),
  );
  const conversation = await setupService.createConversation(
    "owner_one",
    workspace.id,
    project.id,
  );
  const service = createRacingConversationService(connection);
  const input = {
    content: "The same request is retried concurrently.",
    clientMessageId: "client_concurrent_same",
  };

  const [first, retry] = await Promise.all([
    service.createUserMessage(
      "owner_one",
      workspace.id,
      project.id,
      conversation.id,
      input,
    ),
    service.createUserMessage(
      "owner_one",
      workspace.id,
      project.id,
      conversation.id,
      input,
    ),
  ]);

  assert.equal(first.id, retry.id);
  const messages = await service.listMessages(
    "owner_one",
    workspace.id,
    project.id,
    conversation.id,
  );
  assert.deepEqual(
    messages.messages.map((message) => message.id),
    [first.id],
  );
});

test("concurrent reuse of one client message ID with different content conflicts safely", async (t) => {
  const { connection, workspace, project } = await createHarness(t);
  const setupService = new ConversationService(
    createConversationStore(connection.db),
  );
  const conversation = await setupService.createConversation(
    "owner_one",
    workspace.id,
    project.id,
  );
  const service = createRacingConversationService(connection);
  const clientMessageId = "client_concurrent_conflict";

  const results = await Promise.allSettled([
    service.createUserMessage(
      "owner_one",
      workspace.id,
      project.id,
      conversation.id,
      {
        content: "First concurrent payload.",
        clientMessageId,
      },
    ),
    service.createUserMessage(
      "owner_one",
      workspace.id,
      project.id,
      conversation.id,
      {
        content: "Different concurrent payload.",
        clientMessageId,
      },
    ),
  ]);

  const fulfilled = results.filter((result) => result.status === "fulfilled");
  const rejected = results.filter((result) => result.status === "rejected");
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.ok(
    rejected[0].reason instanceof ConversationError &&
      rejected[0].reason.statusCode === 409,
  );

  const messages = await service.listMessages(
    "owner_one",
    workspace.id,
    project.id,
    conversation.id,
  );
  assert.equal(messages.messages.length, 1);
});

test("cursor pagination traverses identical-timestamp messages without gaps, duplicates, or cross-conversation reuse", async (t) => {
  const { connection, workspace, project } = await createHarness(t);
  let sequence = 0;
  const fixedTime = new Date("2026-12-21T00:00:00.000Z");
  const service = new ConversationService(
    createConversationStore(connection.db),
    {
      now: () => fixedTime,
      createId: (prefix) => `${prefix}_${String(++sequence).padStart(4, "0")}`,
    },
  );
  const conversation = await service.createConversation(
    "owner_one",
    workspace.id,
    project.id,
  );

  for (let index = 0; index < 125; index += 1) {
    await service.createUserMessage(
      "owner_one",
      workspace.id,
      project.id,
      conversation.id,
      { content: `Message ${String(index).padStart(3, "0")}` },
    );
  }

  let page = await service.listMessages(
    "owner_one",
    workspace.id,
    project.id,
    conversation.id,
    50,
  );
  assert.equal(page.messages.length, 50);
  assert.equal(page.hasMore, true);
  assert.ok(page.nextCursor);

  await service.createUserMessage(
    "owner_one",
    workspace.id,
    project.id,
    conversation.id,
    { content: "Message 125" },
  );
  await service.createUserMessage(
    "owner_one",
    workspace.id,
    project.id,
    conversation.id,
    { content: "Message 126" },
  );

  const pages = [page.messages];
  while (page.nextCursor) {
    page = await service.listMessages(
      "owner_one",
      workspace.id,
      project.id,
      conversation.id,
      50,
      page.nextCursor,
    );
    pages.unshift(page.messages);
  }
  const allMessages = pages.flat();

  assert.equal(allMessages.length, 125);
  assert.equal(new Set(allMessages.map((message) => message.id)).size, 125);
  assert.deepEqual(
    allMessages.map((message) => message.content),
    Array.from(
      { length: 125 },
      (_, index) => `Message ${String(index).padStart(3, "0")}`,
    ),
  );
  assert.equal(page.hasMore, false);
  assert.equal(page.nextCursor, null);

  const otherConversation = await service.createConversation(
    "owner_one",
    workspace.id,
    project.id,
  );
  const firstPage = await service.listMessages(
    "owner_one",
    workspace.id,
    project.id,
    conversation.id,
    10,
  );
  await assert.rejects(
    service.listMessages(
      "owner_one",
      workspace.id,
      project.id,
      otherConversation.id,
      10,
      firstPage.nextCursor,
    ),
    (error) => error instanceof ConversationError && error.statusCode === 400,
  );
});
