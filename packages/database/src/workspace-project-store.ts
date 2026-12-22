import { and, asc, eq } from "drizzle-orm";

import type { DomainEventEnvelope, OutboxEnvelope } from "@pei/contracts";

import {
  WorkspaceProjectError,
  type MembershipInsert,
  type ProjectInsert,
  type ProjectRecord,
  type ProjectRepositoryRecord,
  type ProjectUpdate,
  type RepositoryInsert,
  type WorkspaceInsert,
  type WorkspaceMembershipRecord,
  type WorkspaceProjectStore,
  type WorkspaceProjectTransaction,
  type WorkspaceRecord,
} from "@pei/domain";

import type { AppDatabase, DatabaseTransaction } from "./index.js";
import {
  outboxMessages,
  projectEvents,
  projectRepositories,
  projects,
  workspaceMemberships,
  workspaces,
} from "./schema/index.js";

function first<T>(rows: T[], description: string): T {
  const row = rows[0];
  if (!row) {
    throw new Error(`Database did not return the inserted ${description}.`);
  }
  return row;
}

function isUniqueViolation(error: unknown): boolean {
  const visited = new Set<object>();
  let current: unknown = error;

  while (
    typeof current === "object" &&
    current !== null &&
    !visited.has(current)
  ) {
    visited.add(current);
    if ("code" in current && current.code === "23505") return true;
    current = "cause" in current ? current.cause : undefined;
  }

  return false;
}

async function translateUniqueViolation<T>(
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new WorkspaceProjectError(
        "CONFLICT",
        "A workspace, project slug, or repository link already exists in this scope.",
      );
    }
    throw error;
  }
}

function createTransactionAdapter(
  transaction: DatabaseTransaction,
): WorkspaceProjectTransaction {
  return {
    appendProjectEvent: async (event: DomainEventEnvelope): Promise<void> => {
      if (!event.project) {
        throw new Error(
          "Project events must contain a workspace-scoped project reference.",
        );
      }
      await transaction.insert(projectEvents).values({
        id: event.eventId,
        workspaceId: event.workspace.workspaceId,
        projectId: event.project.projectId,
        eventType: event.eventType,
        aggregateType: event.aggregateType,
        aggregateId: event.aggregateId,
        correlationId: event.correlationId,
        causationId: event.causationId ?? null,
        schemaVersion: event.schemaVersion,
        payload: event.payload,
        occurredAt: new Date(event.occurredAt),
      });
    },

    enqueueOutboxMessage: async (message: OutboxEnvelope): Promise<void> => {
      await transaction.insert(outboxMessages).values({
        id: message.messageId,
        workspaceId: message.event.workspace.workspaceId,
        eventId: message.event.eventId,
        envelope: message,
        status: "pending",
        attempts: 0,
        availableAt: new Date(message.enqueuedAt),
      });
    },

    insertWorkspace: async (input: WorkspaceInsert): Promise<WorkspaceRecord> =>
      translateUniqueViolation(async () =>
        first(
          await transaction.insert(workspaces).values(input).returning(),
          "workspace",
        ),
      ),

    insertMembership: async (
      input: MembershipInsert,
    ): Promise<WorkspaceMembershipRecord> =>
      translateUniqueViolation(async () =>
        first(
          await transaction
            .insert(workspaceMemberships)
            .values(input)
            .returning(),
          "workspace membership",
        ),
      ),

    findMembership: async (workspaceId, actorId) => {
      const rows = await transaction
        .select()
        .from(workspaceMemberships)
        .where(
          and(
            eq(workspaceMemberships.workspaceId, workspaceId),
            eq(workspaceMemberships.actorId, actorId),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },

    findWorkspace: async (workspaceId) => {
      const rows = await transaction
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .limit(1);
      return rows[0] ?? null;
    },

    insertProject: async (input: ProjectInsert): Promise<ProjectRecord> =>
      translateUniqueViolation(async () =>
        first(
          await transaction.insert(projects).values(input).returning(),
          "project",
        ),
      ),

    listProjects: async (workspaceId) =>
      transaction
        .select()
        .from(projects)
        .where(eq(projects.workspaceId, workspaceId))
        .orderBy(asc(projects.createdAt)),

    findProject: async (workspaceId, projectId) => {
      const rows = await transaction
        .select()
        .from(projects)
        .where(
          and(
            eq(projects.workspaceId, workspaceId),
            eq(projects.id, projectId),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },

    updateProject: async (
      workspaceId,
      projectId,
      input: ProjectUpdate,
    ): Promise<ProjectRecord | null> => {
      const rows = await transaction
        .update(projects)
        .set(input)
        .where(
          and(
            eq(projects.workspaceId, workspaceId),
            eq(projects.id, projectId),
          ),
        )
        .returning();
      return rows[0] ?? null;
    },

    insertRepository: async (
      input: RepositoryInsert,
    ): Promise<ProjectRepositoryRecord> =>
      translateUniqueViolation(async () =>
        first(
          await transaction
            .insert(projectRepositories)
            .values(input)
            .returning(),
          "project repository",
        ),
      ),

    listRepositories: async (workspaceId, projectId) =>
      transaction
        .select()
        .from(projectRepositories)
        .where(
          and(
            eq(projectRepositories.workspaceId, workspaceId),
            eq(projectRepositories.projectId, projectId),
          ),
        )
        .orderBy(asc(projectRepositories.createdAt)),
  };
}

export function createWorkspaceProjectStore(
  db: AppDatabase,
): WorkspaceProjectStore {
  return {
    transaction: async <TResult>(
      operation: (transaction: WorkspaceProjectTransaction) => Promise<TResult>,
    ): Promise<TResult> =>
      db.transaction(async (transaction) =>
        operation(createTransactionAdapter(transaction)),
      ),

    listWorkspacesForActor: async (actorId) => {
      const rows = await db
        .select({ workspace: workspaces })
        .from(workspaces)
        .innerJoin(
          workspaceMemberships,
          eq(workspaceMemberships.workspaceId, workspaces.id),
        )
        .where(eq(workspaceMemberships.actorId, actorId))
        .orderBy(asc(workspaces.createdAt));
      return rows.map((row) => row.workspace);
    },
  };
}
