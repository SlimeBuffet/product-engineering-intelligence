import { and, asc, desc, eq, sql } from "drizzle-orm";

import type {
  ConversationInsert,
  ConversationMessageInsert,
  ConversationMessageRecord,
  ConversationRecord,
  ConversationStore,
  ConversationTransaction,
  ConversationUpdate,
} from "@pei/domain";

import type { AppDatabase, DatabaseTransaction } from "./index.js";
import {
  conversationMessages,
  conversations,
  projects,
  workspaceMemberships,
  workspaces,
} from "./schema/index.js";

function first<T>(rows: T[], description: string): T {
  const row = rows[0];
  if (!row) {
    throw new Error(
      "Database did not return the inserted " + description + ".",
    );
  }
  return row;
}

function createTransactionAdapter(
  transaction: DatabaseTransaction,
): ConversationTransaction {
  return {
    findMembership: async (workspaceId, actorId) => {
      const rows = await transaction
        .select({
          workspaceId: workspaceMemberships.workspaceId,
          actorId: workspaceMemberships.actorId,
          role: workspaceMemberships.role,
        })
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
        .select({
          id: workspaces.id,
          status: workspaces.status,
        })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .limit(1);
      return rows[0] ?? null;
    },

    findProject: async (workspaceId, projectId) => {
      const rows = await transaction
        .select({
          id: projects.id,
          workspaceId: projects.workspaceId,
          status: projects.status,
        })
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

    insertConversation: async (
      input: ConversationInsert,
    ): Promise<ConversationRecord> =>
      first(
        await transaction.insert(conversations).values(input).returning(),
        "conversation",
      ),

    listConversations: async (workspaceId, projectId) =>
      transaction
        .select()
        .from(conversations)
        .where(
          and(
            eq(conversations.workspaceId, workspaceId),
            eq(conversations.projectId, projectId),
          ),
        )
        .orderBy(asc(conversations.createdAt), asc(conversations.id)),

    findConversation: async (workspaceId, projectId, conversationId) => {
      const rows = await transaction
        .select()
        .from(conversations)
        .where(
          and(
            eq(conversations.workspaceId, workspaceId),
            eq(conversations.projectId, projectId),
            eq(conversations.id, conversationId),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },

    updateConversation: async (
      workspaceId,
      projectId,
      conversationId,
      input: ConversationUpdate,
    ) => {
      const rows = await transaction
        .update(conversations)
        .set(input)
        .where(
          and(
            eq(conversations.workspaceId, workspaceId),
            eq(conversations.projectId, projectId),
            eq(conversations.id, conversationId),
          ),
        )
        .returning();
      return rows[0] ?? null;
    },

    findMessageByClientId: async (
      workspaceId,
      projectId,
      conversationId,
      clientMessageId,
    ): Promise<ConversationMessageRecord | null> => {
      const rows = await transaction
        .select()
        .from(conversationMessages)
        .where(
          and(
            eq(conversationMessages.workspaceId, workspaceId),
            eq(conversationMessages.projectId, projectId),
            eq(conversationMessages.conversationId, conversationId),
            eq(conversationMessages.clientMessageId, clientMessageId),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },

    insertMessage: async (
      input: ConversationMessageInsert,
    ): Promise<ConversationMessageRecord> =>
      first(
        await transaction
          .insert(conversationMessages)
          .values(input)
          .returning(),
        "conversation message",
      ),

    findMessageCursor: async (
      workspaceId,
      projectId,
      conversationId,
      messageId,
    ) => {
      const rows = await transaction
        .select({ id: conversationMessages.id })
        .from(conversationMessages)
        .where(
          and(
            eq(conversationMessages.workspaceId, workspaceId),
            eq(conversationMessages.projectId, projectId),
            eq(conversationMessages.conversationId, conversationId),
            eq(conversationMessages.id, messageId),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },

    listMessages: async (
      workspaceId,
      projectId,
      conversationId,
      limit,
      beforeMessageId,
    ) => {
      const scope = and(
        eq(conversationMessages.workspaceId, workspaceId),
        eq(conversationMessages.projectId, projectId),
        eq(conversationMessages.conversationId, conversationId),
      );
      const beforeCursor = beforeMessageId
        ? sql<boolean>`(
            ${conversationMessages.createdAt},
            ${conversationMessages.id}
          ) < (
            SELECT anchor."created_at", anchor."id"
              FROM "pei"."conversation_messages" AS anchor
             WHERE anchor."workspace_id" = ${workspaceId}
               AND anchor."project_id" = ${projectId}
               AND anchor."conversation_id" = ${conversationId}
               AND anchor."id" = ${beforeMessageId}
          )`
        : undefined;
      const rows = await transaction
        .select()
        .from(conversationMessages)
        .where(beforeCursor ? and(scope, beforeCursor) : scope)
        .orderBy(
          desc(conversationMessages.createdAt),
          desc(conversationMessages.id),
        )
        .limit(limit + 1);
      const hasMore = rows.length > limit;
      return {
        messages: rows.slice(0, limit).reverse(),
        hasMore,
      };
    },
  };
}

export function createConversationStore(db: AppDatabase): ConversationStore {
  return {
    transaction: async <TResult>(
      operation: (transaction: ConversationTransaction) => Promise<TResult>,
    ): Promise<TResult> =>
      db.transaction(async (transaction) =>
        operation(createTransactionAdapter(transaction)),
      ),
  };
}
