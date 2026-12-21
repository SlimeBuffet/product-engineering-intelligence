import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const peiSchema = pgSchema("pei");

export const platformMetadata = peiSchema.table("platform_metadata", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", {
    withTimezone: true,
    mode: "date",
  })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {
    withTimezone: true,
    mode: "date",
  })
    .defaultNow()
    .notNull(),
});

export const workspaces = peiSchema.table(
  "workspaces",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    status: text("status")
      .$type<"active" | "suspended">()
      .default("active")
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("workspaces_slug_uq").on(table.slug),
    check(
      "workspaces_status_check",
      sql`${table.status} in ('active', 'suspended')`,
    ),
  ],
);

export const workspaceMemberships = peiSchema.table(
  "workspace_memberships",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    actorId: text("actor_id").notNull(),
    role: text("role").$type<"owner" | "admin" | "member">().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("workspace_memberships_workspace_actor_uq").on(
      table.workspaceId,
      table.actorId,
    ),
    index("workspace_memberships_actor_idx").on(table.actorId),
    check(
      "workspace_memberships_role_check",
      sql`${table.role} in ('owner', 'admin', 'member')`,
    ),
  ],
);

export const projects = peiSchema.table(
  "projects",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description"),
    status: text("status")
      .$type<"active" | "archived">()
      .default("active")
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("projects_workspace_slug_uq").on(table.workspaceId, table.slug),
    unique("projects_workspace_id_id_uq").on(table.workspaceId, table.id),
    index("projects_workspace_status_idx").on(table.workspaceId, table.status),
    check(
      "projects_status_check",
      sql`${table.status} in ('active', 'archived')`,
    ),
  ],
);

export const projectRepositories = peiSchema.table(
  "project_repositories",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    projectId: text("project_id").notNull(),
    provider: text("provider").$type<"github">().notNull(),
    repositoryUrl: text("repository_url").notNull(),
    externalId: text("external_id"),
    defaultBranch: text("default_branch"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "project_repositories_workspace_project_fk",
      columns: [table.workspaceId, table.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }).onDelete("cascade"),
    uniqueIndex("project_repositories_project_provider_url_uq").on(
      table.workspaceId,
      table.projectId,
      table.provider,
      table.repositoryUrl,
    ),
    index("project_repositories_workspace_project_idx").on(
      table.workspaceId,
      table.projectId,
    ),
    check(
      "project_repositories_provider_check",
      sql`${table.provider} = 'github'`,
    ),
  ],
);

export const projectEvents = peiSchema.table(
  "project_events",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    projectId: text("project_id").notNull(),
    eventType: text("event_type").notNull(),
    aggregateType: text("aggregate_type").notNull(),
    aggregateId: text("aggregate_id").notNull(),
    correlationId: text("correlation_id").notNull(),
    causationId: text("causation_id"),
    schemaVersion: text("schema_version").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    occurredAt: timestamp("occurred_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
  },
  (table) => [
    foreignKey({
      name: "project_events_workspace_project_fk",
      columns: [table.workspaceId, table.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }).onDelete("restrict"),
    unique("project_events_workspace_id_id_uq").on(table.workspaceId, table.id),
    index("project_events_workspace_project_occurred_idx").on(
      table.workspaceId,
      table.projectId,
      table.occurredAt,
    ),
    index("project_events_correlation_idx").on(table.correlationId),
    check(
      "project_events_event_type_check",
      sql`${table.eventType} in ('project.created', 'project.updated', 'project.repository_linked')`,
    ),
  ],
);

export const outboxMessages = peiSchema.table(
  "outbox_messages",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    eventId: text("event_id").notNull(),
    envelope: jsonb("envelope")
      .$type<import("@pei/contracts").OutboxEnvelope>()
      .notNull(),
    status: text("status")
      .$type<"pending" | "processing" | "published" | "dead">()
      .default("pending")
      .notNull(),
    attempts: integer("attempts").default(0).notNull(),
    availableAt: timestamp("available_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    lockedAt: timestamp("locked_at", { withTimezone: true, mode: "date" }),
    leaseExpiresAt: timestamp("lease_expires_at", {
      withTimezone: true,
      mode: "date",
    }),
    claimToken: text("claim_token"),
    lastError: text("last_error"),
    publishedAt: timestamp("published_at", {
      withTimezone: true,
      mode: "date",
    }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "outbox_messages_workspace_event_fk",
      columns: [table.workspaceId, table.eventId],
      foreignColumns: [projectEvents.workspaceId, projectEvents.id],
    }).onDelete("cascade"),
    uniqueIndex("outbox_messages_event_uq").on(table.eventId),
    index("outbox_messages_pending_idx").on(
      table.status,
      table.availableAt,
      table.createdAt,
    ),
    index("outbox_messages_workspace_status_idx").on(
      table.workspaceId,
      table.status,
      table.createdAt,
    ),
    check(
      "outbox_messages_status_check",
      sql`${table.status} in ('pending', 'processing', 'published', 'dead')`,
    ),
    check("outbox_messages_attempts_check", sql`${table.attempts} >= 0`),
  ],
);

export const processedMessages = peiSchema.table(
  "processed_messages",
  {
    consumerName: text("consumer_name").notNull(),
    messageId: text("message_id")
      .notNull()
      .references(() => outboxMessages.id, { onDelete: "cascade" }),
    processedAt: timestamp("processed_at", {
      withTimezone: true,
      mode: "date",
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({
      name: "processed_messages_consumer_message_pk",
      columns: [table.consumerName, table.messageId],
    }),
    index("processed_messages_message_idx").on(table.messageId),
  ],
);

export const conversations = peiSchema.table(
  "conversations",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    projectId: text("project_id").notNull(),
    title: text("title"),
    status: text("status")
      .$type<"active" | "archived">()
      .default("active")
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "conversations_workspace_project_fk",
      columns: [table.workspaceId, table.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }).onDelete("cascade"),
    unique("conversations_workspace_project_id_uq").on(
      table.workspaceId,
      table.projectId,
      table.id,
    ),
    index("conversations_workspace_project_created_idx").on(
      table.workspaceId,
      table.projectId,
      table.createdAt,
    ),
    check(
      "conversations_status_check",
      sql`${table.status} in ('active', 'archived')`,
    ),
    check(
      "conversations_title_check",
      sql`
        ${table.title} is null or (
          char_length(${table.title}) between 1 and 200
          and ${table.title} ~ '^[[:space:]]*[^[:space:]]'
        )
      `,
    ),
  ],
);

export const conversationMessages = peiSchema.table(
  "conversation_messages",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    projectId: text("project_id").notNull(),
    conversationId: text("conversation_id").notNull(),
    role: text("role").$type<"user" | "assistant" | "tool">().notNull(),
    content: text("content").notNull(),
    clientMessageId: text("client_message_id"),
    inReplyToMessageId: text("in_reply_to_message_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "conversation_messages_workspace_conversation_fk",
      columns: [table.workspaceId, table.projectId, table.conversationId],
      foreignColumns: [
        conversations.workspaceId,
        conversations.projectId,
        conversations.id,
      ],
    }).onDelete("cascade"),
    unique("conversation_messages_workspace_conversation_id_uq").on(
      table.workspaceId,
      table.projectId,
      table.conversationId,
      table.id,
    ),
    uniqueIndex("conversation_messages_client_id_uq").on(
      table.workspaceId,
      table.projectId,
      table.conversationId,
      table.clientMessageId,
    ),
    index("conversation_messages_chronology_idx").on(
      table.workspaceId,
      table.projectId,
      table.conversationId,
      table.createdAt,
      table.id,
    ),
    check(
      "conversation_messages_role_check",
      sql`${table.role} in ('user', 'assistant', 'tool')`,
    ),
    check(
      "conversation_messages_content_check",
      sql`
        char_length(${table.content}) between 1 and 40000
        and ${table.content} ~ '^[[:space:]]*[^[:space:]]'
      `,
    ),
  ],
);

export const schema = {
  platformMetadata,
  workspaces,
  workspaceMemberships,
  projects,
  projectRepositories,
  conversations,
  conversationMessages,
  projectEvents,
  outboxMessages,
  processedMessages,
};

        )
      `,
    ),
  ],
);

export const conversationMessages = peiSchema.table(
  "conversation_messages",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    projectId: text("project_id").notNull(),
    conversationId: text("conversation_id").notNull(),
    role: text("role").$type<"user" | "assistant" | "tool">().notNull(),
    content: text("content").notNull(),
    clientMessageId: text("client_message_id"),
    inReplyToMessageId: text("in_reply_to_message_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "conversation_messages_workspace_conversation_fk",
      columns: [table.workspaceId, table.projectId, table.conversationId],
      foreignColumns: [
        conversations.workspaceId,
        conversations.projectId,
        conversations.id,
      ],
    }).onDelete("cascade"),
    unique("conversation_messages_workspace_conversation_id_uq").on(
      table.workspaceId,
      table.projectId,
      table.conversationId,
      table.id,
    ),
    uniqueIndex("conversation_messages_client_id_uq").on(
      table.workspaceId,
      table.projectId,
      table.conversationId,
      table.clientMessageId,
    ),
    index("conversation_messages_chronology_idx").on(
      table.workspaceId,
      table.projectId,
      table.conversationId,
      table.createdAt,
      table.id,
    ),
    check(
      "conversation_messages_role_check",
      sql`${table.role} in ('user', 'assistant', 'tool')`,
    ),
    check(
      "conversation_messages_content_check",
      sql`
        char_length(${table.content}) between 1 and 40000
        and length(btrim(${table.content})) > 0
      `,
    ),
  ],
);

export const schema = {
  platformMetadata,
  workspaces,
  workspaceMemberships,
  projects,
  projectRepositories,
  conversations,
  conversationMessages,
  projectEvents,
  outboxMessages,
  processedMessages,
};

      `,
    ),
  ],
);

export const schema = {
  platformMetadata,
  workspaces,
  workspaceMemberships,
  projects,
  projectRepositories,
  conversations,
  conversationMessages,
  projectEvents,
  outboxMessages,
  processedMessages,
};

        )
      `,
    ),
  ],
);

export const conversationMessages = peiSchema.table(
  "conversation_messages",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    projectId: text("project_id").notNull(),
    conversationId: text("conversation_id").notNull(),
    role: text("role").$type<"user" | "assistant" | "tool">().notNull(),
    content: text("content").notNull(),
    clientMessageId: text("client_message_id"),
    inReplyToMessageId: text("in_reply_to_message_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "conversation_messages_workspace_conversation_fk",
      columns: [table.workspaceId, table.projectId, table.conversationId],
      foreignColumns: [
        conversations.workspaceId,
        conversations.projectId,
        conversations.id,
      ],
    }).onDelete("cascade"),
    unique("conversation_messages_workspace_conversation_id_uq").on(
      table.workspaceId,
      table.projectId,
      table.conversationId,
      table.id,
    ),
    uniqueIndex("conversation_messages_client_id_uq").on(
      table.workspaceId,
      table.projectId,
      table.conversationId,
      table.clientMessageId,
    ),
    index("conversation_messages_chronology_idx").on(
      table.workspaceId,
      table.projectId,
      table.conversationId,
      table.createdAt,
      table.id,
    ),
    check(
      "conversation_messages_role_check",
      sql`${table.role} in ('user', 'assistant', 'tool')`,
    ),
    check(
      "conversation_messages_content_check",
      sql`
        char_length(${table.content}) between 1 and 40000
        and length(btrim(${table.content})) > 0
      `,
    ),
  ],
);

export const schema = {
  platformMetadata,
  workspaces,
  workspaceMemberships,
  projects,
  projectRepositories,
  conversations,
  conversationMessages,
  projectEvents,
  outboxMessages,
  processedMessages,
};
