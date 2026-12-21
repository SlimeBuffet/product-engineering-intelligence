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

test(
  "persists a conversation, renames it, and stores idempotent user messages",
  async (t) => {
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
      messages.map((message) => message.id),
      [first.id, second.id],
    );
    assert.deepEqual(
      messages.map((message) => message.content),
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
  },
);

test(
  "conversation membership and workspace/project scope are enforced",
  async (t) => {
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
  },
);

test(
  "database composite foreign keys reject cross-project and cross-conversation records",
  async (t) => {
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
  },
);

test(
  "database checks reject unsupported roles, blank content, and invalid titles",
  async (t) => {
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
  },
);
