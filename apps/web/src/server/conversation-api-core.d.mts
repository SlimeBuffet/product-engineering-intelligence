export type ConversationApiResult<T = unknown> = {
  status: number;
  body: T;
};

export class ConversationApiError extends Error {
  status: number;
  body: unknown;
  constructor(status: number, body: unknown);
}

export function createConversationApiClient(options: {
  apiBaseUrl: string;
  getAccessToken: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
  environment?: string;
  timeoutMs?: number;
}): {
  listConversations(input: {
    workspaceId: string;
    projectId: string;
  }): Promise<ConversationApiResult>;
  createConversation(input: {
    workspaceId: string;
    projectId: string;
    title?: string;
  }): Promise<ConversationApiResult>;
  getConversation(input: {
    workspaceId: string;
    projectId: string;
    conversationId: string;
  }): Promise<ConversationApiResult>;
  renameConversation(input: {
    workspaceId: string;
    projectId: string;
    conversationId: string;
    title: string;
  }): Promise<ConversationApiResult>;
  listMessages(input: {
    workspaceId: string;
    projectId: string;
    conversationId: string;
    limit?: number;
    before?: string;
  }): Promise<ConversationApiResult>;
  appendUserMessage(input: {
    workspaceId: string;
    projectId: string;
    conversationId: string;
    content: string;
    clientMessageId?: string;
  }): Promise<ConversationApiResult>;
};
