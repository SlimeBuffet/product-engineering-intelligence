import {
  check,
  foreignKey,
  index,
  jsonb,
  pgSchema,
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

export const schema = {
  platformMetadata,
  workspaces,
  workspaceMemberships,
  projects,
  projectRepositories,
};
