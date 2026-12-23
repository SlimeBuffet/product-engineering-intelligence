import assert from "node:assert/strict";
import test from "node:test";
import {
  AgentResultEnvelopeSchema,
  ApiErrorEnvelopeSchema,
  ContractValidationError,
  DomainEventEnvelopeSchema,
  PaginationQuerySchema,
  UtcTimestampSchema,
  parseContract,
} from "../dist/index.js";
const timestamp = "2026-12-20T05:00:00.000Z";
test("accepts valid versioned API error envelopes", () => {
  const value = parseContract(ApiErrorEnvelopeSchema, {
    schemaVersion: "v1",
    error: {
      code: "VALIDATION_ERROR",
      message: "The request is invalid.",
      requestId: "req_01",
      issues: [{ path: "/name", message: "Expected a non-empty value." }],
    },
  });
  assert.equal(value.error.code, "VALIDATION_ERROR");
  assert.equal(value.schemaVersion, "v1");
});
test("rejects unknown fields at the API boundary", () => {
  assert.throws(
    () =>
      parseContract(PaginationQuerySchema, {
        limit: 25,
        cursor: "next",
        internalDebug: true,
      }),
    ContractValidationError,
  );
});
test("rejects invalid pagination bounds and types", () => {
  assert.throws(
    () => parseContract(PaginationQuerySchema, { limit: 0 }),
    ContractValidationError,
  );
  assert.throws(
    () => parseContract(PaginationQuerySchema, { limit: "25" }),
    ContractValidationError,
  );
  assert.throws(
    () => parseContract(PaginationQuerySchema, { limit: 101 }),
    ContractValidationError,
  );
});
test("rejects malformed and impossible UTC timestamps", () => {
  assert.equal(parseContract(UtcTimestampSchema, timestamp), timestamp);
  assert.throws(
    () => parseContract(UtcTimestampSchema, "yesterday"),
    ContractValidationError,
  );
  assert.throws(
    () => parseContract(UtcTimestampSchema, "2026-02-31T05:00:00.000Z"),
    ContractValidationError,
  );
});
test("accepts a valid project event envelope", () => {
  const value = parseContract(DomainEventEnvelopeSchema, {
    schemaVersion: "v1",
    eventId: "evt_01",
    eventType: "project.created",
    occurredAt: timestamp,
    workspace: { workspaceId: "ws_01" },
    project: { workspaceId: "ws_01", projectId: "prj_01" },
    aggregateType: "project",
    aggregateId: "prj_01",
    correlationId: "corr_01",
    payload: { name: "Example project" },
  });
  assert.equal(value.eventType, "project.created");
});
test("rejects a project ref whose workspace scope is incomplete", () => {
  assert.throws(
    () =>
      parseContract(DomainEventEnvelopeSchema, {
        schemaVersion: "v1",
        eventId: "evt_01",
        eventType: "project.created",
        occurredAt: timestamp,
        workspace: { workspaceId: "ws_01" },
        project: { projectId: "prj_01" },
        aggregateType: "project",
        aggregateId: "prj_01",
        correlationId: "corr_01",
        payload: {},
      }),
    ContractValidationError,
  );
});
test("accepts a normalized agent result without vendor SDK fields", () => {
  const value = parseContract(AgentResultEnvelopeSchema, {
    schemaVersion: "v1",
    taskId: "task_01",
    attempt: 1,
    status: "completed",
    summary: "Implemented the requested change.",
    completedAt: timestamp,
    artifacts: [],
    evidence: [
      {
        kind: "test",
        uri: "artifact://runs/run_01/test-report",
      },
    ],
    provider: {
      providerId: "provider.example",
      modelId: "model.example",
    },
    usage: {
      inputTokens: 1200,
      outputTokens: 350,
      estimatedCostMicros: 42,
    },
  });
  assert.equal(value.status, "completed");
  assert.equal(value.provider.providerId, "provider.example");
});
test("rejects an unrecognized agent execution status", () => {
  assert.throws(
    () =>
      parseContract(AgentResultEnvelopeSchema, {
        schemaVersion: "v1",
        taskId: "task_01",
        attempt: 1,
        status: "success",
        summary: "Done.",
        completedAt: timestamp,
        artifacts: [],
        evidence: [],
        provider: { providerId: "p", modelId: "m" },
      }),
    ContractValidationError,
  );
});

import {
  CreateProjectInputSchema,
  CreateWorkspaceInputSchema,
  LinkProjectRepositoryInputSchema,
  ProjectSchema,
  UpdateProjectInputSchema,
  WorkspaceMembershipSchema,
  WorkspaceSchema,
  parseContract as parseWorkspaceContract,
} from "../dist/index.js";

test("accepts workspace and owner membership contracts with canonical IDs and timestamps", () => {
  const workspace = parseWorkspaceContract(WorkspaceSchema, {
    schemaVersion: "v1",
    workspaceId: "ws_01",
    name: "Engineering",
    slug: "engineering",
    status: "active",
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  const membership = parseWorkspaceContract(WorkspaceMembershipSchema, {
    schemaVersion: "v1",
    workspaceId: "ws_01",
    actorId: "actor_01",
    role: "owner",
    createdAt: timestamp,
  });

  assert.equal(workspace.workspaceId, membership.workspaceId);
  assert.equal(membership.role, "owner");
});

test("rejects malformed workspace slugs and client-supplied owner assignment", () => {
  assert.throws(
    () =>
      parseWorkspaceContract(CreateWorkspaceInputSchema, {
        name: "Engineering",
        slug: "Not A Slug",
      }),
    ContractValidationError,
  );
  assert.throws(
    () =>
      parseWorkspaceContract(CreateWorkspaceInputSchema, {
        name: "Engineering",
        slug: "engineering",
        role: "owner",
      }),
    ContractValidationError,
  );
});

test("validates project references and prevents empty update bodies", () => {
  const project = parseWorkspaceContract(ProjectSchema, {
    schemaVersion: "v1",
    workspaceId: "ws_01",
    projectId: "prj_01",
    name: "Core Platform",
    slug: "core-platform",
    status: "active",
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  assert.equal(project.workspaceId, "ws_01");
  assert.throws(
    () => parseWorkspaceContract(UpdateProjectInputSchema, {}),
    ContractValidationError,
  );
  assert.throws(
    () =>
      parseWorkspaceContract(CreateProjectInputSchema, {
        name: "Core",
        slug: "core",
        unexpected: true,
      }),
    ContractValidationError,
  );
});

test("repository-link input accepts metadata only and rejects extra fields", () => {
  const input = parseWorkspaceContract(LinkProjectRepositoryInputSchema, {
    repositoryUrl: "https://github.com/example/project",
    defaultBranch: "main",
  });
  assert.equal(input.repositoryUrl, "https://github.com/example/project");
  assert.throws(
    () =>
      parseWorkspaceContract(LinkProjectRepositoryInputSchema, {
        repositoryUrl: "https://github.com/example/project",
        accessToken: "must-not-be-accepted",
      }),
    ContractValidationError,
  );
});

import {
  ConversationMessagePaginationSchema,
  ConversationMessageSchema,
  ConversationRefSchema,
  ConversationSchema,
  CreateConversationInputSchema,
  CreateUserMessageInputSchema,
  UpdateConversationInputSchema,
  parseContract as parseConversationContract,
} from "../dist/index.js";

const conversationFixture = {
  schemaVersion: "v1",
  conversationId: "conv_01",
  workspaceId: "ws_01",
  projectId: "prj_01",
  title: "Initial product discovery",
  status: "active",
  createdAt: timestamp,
  updatedAt: timestamp,
};

test("accepts a conversation and an explicit workspace/project reference", () => {
  const conversation = parseConversationContract(
    ConversationSchema,
    conversationFixture,
  );
  const reference = parseConversationContract(ConversationRefSchema, {
    workspaceId: "ws_01",
    projectId: "prj_01",
    conversationId: "conv_01",
  });

  assert.equal(conversation.conversationId, reference.conversationId);
  assert.equal(conversation.status, "active");
});

test("rejects invalid conversation states and caller-supplied authority fields", () => {
  assert.throws(
    () =>
      parseConversationContract(ConversationSchema, {
        ...conversationFixture,
        status: "deleted",
      }),
    ContractValidationError,
  );
  assert.throws(
    () =>
      parseConversationContract(ConversationSchema, {
        ...conversationFixture,
        actorId: "attacker_01",
      }),
    ContractValidationError,
  );
  assert.throws(
    () =>
      parseConversationContract(ConversationRefSchema, {
        workspaceId: "ws_01",
        projectId: "prj_01",
        conversationId: "conv_01",
        owner: true,
      }),
    ContractValidationError,
  );
});

test("accepts persisted user, assistant, and tool messages with scoped identity", () => {
  const roles = ["user", "assistant", "tool"];

  for (const [index, role] of roles.entries()) {
    const message = parseConversationContract(ConversationMessageSchema, {
      schemaVersion: "v1",
      messageId: "msg_0" + index,
      workspaceId: "ws_01",
      projectId: "prj_01",
      conversationId: "conv_01",
      role,
      content: "A message with a valid persisted role.",
      createdAt: timestamp,
    });

    assert.equal(message.role, role);
    assert.equal(message.conversationId, "conv_01");
  }
});

test("accepts the archived conversation lifecycle state", () => {
  const archived = parseConversationContract(ConversationSchema, {
    ...conversationFixture,
    status: "archived",
  });

  assert.equal(archived.status, "archived");
});

test("rejects unsupported message roles, missing scope, and invalid timestamps", () => {
  const base = {
    schemaVersion: "v1",
    messageId: "msg_01",
    workspaceId: "ws_01",
    projectId: "prj_01",
    conversationId: "conv_01",
    content: "Hello",
    createdAt: timestamp,
  };

  assert.throws(
    () =>
      parseConversationContract(ConversationMessageSchema, {
        ...base,
        role: "system",
      }),
    ContractValidationError,
  );
  assert.throws(
    () =>
      parseConversationContract(ConversationMessageSchema, {
        ...base,
        role: "user",
        workspaceId: undefined,
      }),
    ContractValidationError,
  );
  assert.throws(
    () =>
      parseConversationContract(ConversationMessageSchema, {
        ...base,
        role: "user",
        createdAt: "not-a-timestamp",
      }),
    ContractValidationError,
  );
});

test("accepts only caller-controlled conversation creation fields", () => {
  assert.deepEqual(
    parseConversationContract(CreateConversationInputSchema, {
      title: "New project idea",
    }),
    { title: "New project idea" },
  );
  assert.deepEqual(
    parseConversationContract(CreateConversationInputSchema, {}),
    {},
  );
  assert.throws(
    () =>
      parseConversationContract(CreateConversationInputSchema, {
        title: "New project idea",
        workspaceId: "attacker_workspace",
      }),
    ContractValidationError,
  );
});

test("user message input cannot choose its role or resource scope", () => {
  const input = parseConversationContract(CreateUserMessageInputSchema, {
    content: "I want to build a scheduling platform.",
    clientMessageId: "client_msg_01",
  });

  assert.equal(input.clientMessageId, "client_msg_01");
  assert.throws(
    () =>
      parseConversationContract(CreateUserMessageInputSchema, {
        content: "Hello",
        role: "assistant",
      }),
    ContractValidationError,
  );
  assert.throws(
    () =>
      parseConversationContract(CreateUserMessageInputSchema, {
        content: "Hello",
        workspaceId: "attacker_workspace",
        projectId: "attacker_project",
        conversationId: "attacker_conversation",
      }),
    ContractValidationError,
  );
});

test("enforces message content bounds and non-empty conversation updates", () => {
  assert.throws(
    () =>
      parseConversationContract(CreateUserMessageInputSchema, {
        content: "",
      }),
    ContractValidationError,
  );
  assert.throws(
    () =>
      parseConversationContract(CreateUserMessageInputSchema, {
        content: "x".repeat(40_001),
      }),
    ContractValidationError,
  );
  assert.throws(
    () => parseConversationContract(UpdateConversationInputSchema, {}),
    ContractValidationError,
  );
  assert.throws(
    () =>
      parseConversationContract(UpdateConversationInputSchema, {
        status: "archived",
      }),
    ContractValidationError,
  );
  assert.deepEqual(
    parseConversationContract(UpdateConversationInputSchema, {
      title: "Renamed conversation",
    }),
    { title: "Renamed conversation" },
  );
});

test("accepts bounded message pagination metadata", () => {
  assert.deepEqual(
    parseConversationContract(ConversationMessagePaginationSchema, {
      hasMore: true,
      nextCursor: "opaque_cursor",
    }),
    { hasMore: true, nextCursor: "opaque_cursor" },
  );
  assert.deepEqual(
    parseConversationContract(ConversationMessagePaginationSchema, {
      hasMore: false,
      nextCursor: null,
    }),
    { hasMore: false, nextCursor: null },
  );
  assert.throws(
    () =>
      parseConversationContract(ConversationMessagePaginationSchema, {
        hasMore: true,
        nextCursor: "cursor",
        totalCount: 500,
      }),
    ContractValidationError,
  );
});
