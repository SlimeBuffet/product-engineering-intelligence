import { randomUUID } from "node:crypto";

export type ConversationStatus = "active" | "archived";
export type ConversationMessageRole = "user" | "assistant" | "tool";

export interface ConversationRecord {
  id: string;
  workspaceId: string;
  projectId: string;
  title: string | null;
  status: ConversationStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface ConversationMessageRecord {
  id: string;
  workspaceId: string;
  projectId: string;
  conversationId: string;
  role: ConversationMessageRole;
  content: string;
  clientMessageId: string | null;
  inReplyToMessageId: string | null;
  createdAt: Date;
}

export interface ConversationMessagePage {
  messages: ConversationMessageRecord[];
  hasMore: boolean;
  nextCursor: string | null;
}

export interface ConversationMessageStorePage {
  messages: ConversationMessageRecord[];
  hasMore: boolean;
}

export interface ConversationWorkspaceRecord {
  id: string;
  status: "active" | "suspended";
}

export interface ConversationProjectRecord {
  id: string;
  workspaceId: string;
  status: "active" | "archived";
}

export interface ConversationMembershipRecord {
  workspaceId: string;
  actorId: string;
  role: "owner" | "admin" | "member";
}

export interface ConversationInsert {
  id: string;
  workspaceId: string;
  projectId: string;
  title: string | null;
  status: ConversationStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface ConversationUpdate {
  title: string;
  updatedAt: Date;
}

export interface ConversationMessageInsert {
  id: string;
  workspaceId: string;
  projectId: string;
  conversationId: string;
  role: ConversationMessageRole;
  content: string;
  clientMessageId: string | null;
  inReplyToMessageId: string | null;
  createdAt: Date;
}

export interface ConversationTransaction {
  findMembership(
    workspaceId: string,
    actorId: string,
  ): Promise<ConversationMembershipRecord | null>;
  findWorkspace(
    workspaceId: string,
  ): Promise<ConversationWorkspaceRecord | null>;
  findProject(
    workspaceId: string,
    projectId: string,
  ): Promise<ConversationProjectRecord | null>;
  insertConversation(input: ConversationInsert): Promise<ConversationRecord>;
  listConversations(
    workspaceId: string,
    projectId: string,
  ): Promise<ConversationRecord[]>;
  findConversation(
    workspaceId: string,
    projectId: string,
    conversationId: string,
  ): Promise<ConversationRecord | null>;
  updateConversation(
    workspaceId: string,
    projectId: string,
    conversationId: string,
    input: ConversationUpdate,
  ): Promise<ConversationRecord | null>;
  findMessageByClientId(
    workspaceId: string,
    projectId: string,
    conversationId: string,
    clientMessageId: string,
  ): Promise<ConversationMessageRecord | null>;
  insertMessage(
    input: ConversationMessageInsert,
  ): Promise<ConversationMessageRecord>;
  findMessageCursor(
    workspaceId: string,
    projectId: string,
    conversationId: string,
    messageId: string,
  ): Promise<{ id: string } | null>;
  listMessages(
    workspaceId: string,
    projectId: string,
    conversationId: string,
    limit: number,
    beforeMessageId: string | null,
  ): Promise<ConversationMessageStorePage>;
}

export interface ConversationStore {
  transaction<TResult>(
    operation: (transaction: ConversationTransaction) => Promise<TResult>,
  ): Promise<TResult>;
}

export type ConversationErrorCode = "NOT_FOUND" | "CONFLICT" | "INVALID_INPUT";

export class ConversationError extends Error {
  readonly code: ConversationErrorCode;
  readonly statusCode: number;

  constructor(code: ConversationErrorCode, message: string) {
    super(message);
    this.name = "ConversationError";
    this.code = code;
    this.statusCode =
      code === "NOT_FOUND" ? 404 : code === "INVALID_INPUT" ? 400 : 409;
  }
}

export interface ConversationServiceOptions {
  now?: () => Date;
  createId?: (prefix: "conv" | "msg") => string;
}

function requireActorId(value: string): string {
  const actorId = value.trim();
  if (!actorId || actorId.length > 128) {
    throw new ConversationError(
      "NOT_FOUND",
      "Workspace or project was not found.",
    );
  }
  return actorId;
}

function normalizeTitle(value: string | undefined): string | null {
  if (value === undefined) return null;
  const title = value.trim();
  if (!title || title.length > 200) {
    throw new ConversationError(
      "INVALID_INPUT",
      "Conversation title must contain between 1 and 200 characters.",
    );
  }
  return title;
}

function normalizeContent(value: string): string {
  const content = value;
  const characterCount = Array.from(content).length;
  if (!content.trim() || characterCount > 40_000) {
    throw new ConversationError(
      "INVALID_INPUT",
      "Message content must contain between 1 and 40000 characters.",
    );
  }
  return content;
}

function normalizeClientMessageId(value: string | undefined): string | null {
  if (value === undefined) return null;
  if (value.length > 128 || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.test(value)) {
    throw new ConversationError(
      "INVALID_INPUT",
      "Client message ID must be a valid identifier of at most 128 characters.",
    );
  }
  return value;
}


interface MessageCursorPayload {
  version: 1;
  workspaceId: string;
  projectId: string;
  conversationId: string;
  beforeMessageId: string;
}

function invalidMessageCursor(): ConversationError {
  return new ConversationError(
    "INVALID_INPUT",
    "Message cursor is invalid for this conversation.",
  );
}

function encodeMessageCursor(
  workspaceId: string,
  projectId: string,
  conversationId: string,
  beforeMessageId: string,
): string {
  const payload: MessageCursorPayload = {
    version: 1,
    workspaceId,
    projectId,
    conversationId,
    beforeMessageId,
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decodeMessageCursor(
  cursor: string,
  workspaceId: string,
  projectId: string,
  conversationId: string,
): string {
  if (
    cursor.length > 2048 ||
    !/^[A-Za-z0-9_-]+$/.test(cursor)
  ) {
    throw invalidMessageCursor();
  }

  try {
    const decoded = Buffer.from(cursor, "base64url");
    if (decoded.toString("base64url") !== cursor) {
      throw invalidMessageCursor();
    }

    const value: unknown = JSON.parse(decoded.toString("utf8"));
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw invalidMessageCursor();
    }

    const payload = value as Record<string, unknown>;
    const expectedKeys = [
      "beforeMessageId",
      "conversationId",
      "projectId",
      "version",
      "workspaceId",
    ];
    const actualKeys = Object.keys(payload).sort();
    if (
      actualKeys.length !== expectedKeys.length ||
      actualKeys.some((key, index) => key !== expectedKeys[index]) ||
      payload.version !== 1 ||
      payload.workspaceId !== workspaceId ||
      payload.projectId !== projectId ||
      payload.conversationId !== conversationId ||
      typeof payload.beforeMessageId !== "string" ||
      !payload.beforeMessageId.trim() ||
      payload.beforeMessageId.length > 128
    ) {
      throw invalidMessageCursor();
    }

    return payload.beforeMessageId;
  } catch (error) {
    if (error instanceof ConversationError) throw error;
    throw invalidMessageCursor();
  }
}

function isUniqueViolation(error: unknown) {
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

export class ConversationService {
  private readonly now: () => Date;
  private readonly createId: (prefix: "conv" | "msg") => string;

  constructor(
    private readonly store: ConversationStore,
    options: ConversationServiceOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.createId =
      options.createId ?? ((prefix) => prefix + "_" + randomUUID());
  }

  async createConversation(
    actorId: string,
    workspaceId: string,
    projectId: string,
    input: { title?: string } = {},
  ): Promise<ConversationRecord> {
    const actor = requireActorId(actorId);
    const title = normalizeTitle(input.title);
    const now = this.now();

    return this.store.transaction(async (transaction) => {
      await this.requireScope(transaction, actor, workspaceId, projectId, true);
      return transaction.insertConversation({
        id: this.createId("conv"),
        workspaceId,
        projectId,
        title,
        status: "active",
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  async listConversations(
    actorId: string,
    workspaceId: string,
    projectId: string,
  ): Promise<ConversationRecord[]> {
    const actor = requireActorId(actorId);
    return this.store.transaction(async (transaction) => {
      await this.requireScope(
        transaction,
        actor,
        workspaceId,
        projectId,
        false,
      );
      return transaction.listConversations(workspaceId, projectId);
    });
  }

  async getConversation(
    actorId: string,
    workspaceId: string,
    projectId: string,
    conversationId: string,
  ): Promise<ConversationRecord> {
    const actor = requireActorId(actorId);
    return this.store.transaction(async (transaction) => {
      await this.requireScope(
        transaction,
        actor,
        workspaceId,
        projectId,
        false,
      );
      const conversation = await transaction.findConversation(
        workspaceId,
        projectId,
        conversationId,
      );
      if (!conversation) this.notFound();
      return conversation;
    });
  }

  async renameConversation(
    actorId: string,
    workspaceId: string,
    projectId: string,
    conversationId: string,
    title: string,
  ): Promise<ConversationRecord> {
    const actor = requireActorId(actorId);
    const normalizedTitle = normalizeTitle(title);
    if (!normalizedTitle) {
      throw new ConversationError(
        "INVALID_INPUT",
        "A conversation title is required.",
      );
    }
    const updatedAt = this.now();

    return this.store.transaction(async (transaction) => {
      await this.requireScope(transaction, actor, workspaceId, projectId, true);
      const conversation = await transaction.findConversation(
        workspaceId,
        projectId,
        conversationId,
      );
      if (!conversation) this.notFound();
      if (conversation.status !== "active") {
        throw new ConversationError(
          "CONFLICT",
          "Archived conversations cannot be renamed.",
        );
      }
      const updated = await transaction.updateConversation(
        workspaceId,
        projectId,
        conversationId,
        { title: normalizedTitle, updatedAt },
      );
      if (!updated) this.notFound();
      return updated;
    });
  }

  async createUserMessage(
    actorId: string,
    workspaceId: string,
    projectId: string,
    conversationId: string,
    input: { content: string; clientMessageId?: string },
  ): Promise<ConversationMessageRecord> {
    const actor = requireActorId(actorId);
    const content = normalizeContent(input.content);
    const clientMessageId = normalizeClientMessageId(input.clientMessageId);

    try {
      return await this.store.transaction(async (transaction) => {
        await this.requireScope(
          transaction,
          actor,
          workspaceId,
          projectId,
          false,
        );
        const conversation = await transaction.findConversation(
          workspaceId,
          projectId,
          conversationId,
        );
        if (!conversation) this.notFound();

        // Resolve a previously committed request before checking lifecycle.
        // A retry is not a new message, even if the conversation was archived
        // after the original insert completed.
        if (clientMessageId) {
          const existing = await transaction.findMessageByClientId(
            workspaceId,
            projectId,
            conversationId,
            clientMessageId,
          );
          if (existing) return this.resolveIdempotentRetry(existing, content);
        }

        // Idempotent replays are read-only and remain valid after project archive.
        // A genuinely new message must pass the active-project gate before insert.
        await this.requireScope(
          transaction,
          actor,
          workspaceId,
          projectId,
          true,
        );

        if (conversation.status !== "active") {
          throw new ConversationError(
            "CONFLICT",
            "Archived conversations cannot receive messages.",
          );
        }

        return transaction.insertMessage({
          id: this.createId("msg"),
          workspaceId,
          projectId,
          conversationId,
          role: "user",
          content,
          clientMessageId,
          inReplyToMessageId: null,
          createdAt: this.now(),
        });
      });
    } catch (error) {
      // A concurrent retry may win the unique client-message key after the
      // initial lookup. Resolve it in a fresh transaction after rollback.
      if (!clientMessageId || !isUniqueViolation(error)) throw error;
      return this.store.transaction(async (transaction) => {
        await this.requireScope(
          transaction,
          actor,
          workspaceId,
          projectId,
          false,
        );
        const existing = await transaction.findMessageByClientId(
          workspaceId,
          projectId,
          conversationId,
          clientMessageId,
        );
        if (!existing) throw error;
        return this.resolveIdempotentRetry(existing, content);
      });
    }
  }

  async listMessages(
    actorId: string,
    workspaceId: string,
    projectId: string,
    conversationId: string,
    limit = 50,
    before?: string,
  ): Promise<ConversationMessagePage> {
    const actor = requireActorId(actorId);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new ConversationError(
        "INVALID_INPUT",
        "Message limit must be an integer from 1 to 100.",
      );
    }

    return this.store.transaction(async (transaction) => {
      await this.requireScope(
        transaction,
        actor,
        workspaceId,
        projectId,
        false,
      );
      const conversation = await transaction.findConversation(
        workspaceId,
        projectId,
        conversationId,
      );
      if (!conversation) this.notFound();

      const beforeMessageId =
        before === undefined
          ? null
          : decodeMessageCursor(
              before,
              workspaceId,
              projectId,
              conversationId,
            );

      if (beforeMessageId) {
        const cursorMessage = await transaction.findMessageCursor(
          workspaceId,
          projectId,
          conversationId,
          beforeMessageId,
        );
        if (!cursorMessage) throw invalidMessageCursor();
      }

      const page = await transaction.listMessages(
        workspaceId,
        projectId,
        conversationId,
        limit,
        beforeMessageId,
      );
      const firstMessage = page.messages[0];

      return {
        messages: page.messages,
        hasMore: page.hasMore,
        nextCursor:
          page.hasMore && firstMessage
            ? encodeMessageCursor(
                workspaceId,
                projectId,
                conversationId,
                firstMessage.id,
              )
            : null,
      };
    });
  }

  private async requireScope(
    transaction: ConversationTransaction,
    actorId: string,
    workspaceId: string,
    projectId: string,
    requireActiveProject: boolean,
  ): Promise<void> {
    const membership = await transaction.findMembership(workspaceId, actorId);
    if (!membership) this.notFound();

    const workspace = await transaction.findWorkspace(workspaceId);
    if (!workspace || workspace.status !== "active") this.notFound();

    const project = await transaction.findProject(workspaceId, projectId);
    if (!project) this.notFound();
    if (requireActiveProject && project.status !== "active") {
      throw new ConversationError(
        "CONFLICT",
        "Archived projects cannot start conversations.",
      );
    }
  }

  private resolveIdempotentRetry(
    existing: ConversationMessageRecord,
    content: string,
  ): ConversationMessageRecord {
    if (existing.content !== content || existing.role !== "user") {
      throw new ConversationError(
        "CONFLICT",
        "Client message ID has already been used for different content.",
      );
    }
    return existing;
  }

  private notFound(): never {
    throw new ConversationError(
      "NOT_FOUND",
      "Workspace, project, or conversation was not found.",
    );
  }
}
