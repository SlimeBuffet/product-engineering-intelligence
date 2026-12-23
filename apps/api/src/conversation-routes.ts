import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import Type from "typebox";

import {
  ApiErrorEnvelopeSchema,
  CONTRACT_VERSION,
  ConversationMessagePaginationSchema,
  ConversationMessageSchema,
  ConversationSchema,
  CreateConversationInputSchema,
  CreateUserMessageInputSchema,
  IdentifierSchema,
  UpdateConversationInputSchema,
} from "@pei/contracts";
import {
  ConversationError,
  type ConversationService,
  type ConversationMessageRecord,
  type ConversationRecord,
} from "@pei/domain";

import type { ResolveActor } from "./workspace-routes.js";

export interface ConversationRouteOptions {
  service: ConversationService;
  resolveActor: ResolveActor;
}

const ProjectParamsSchema = Type.Object(
  {
    workspaceId: IdentifierSchema,
    projectId: IdentifierSchema,
  },
  { additionalProperties: false },
);

const ConversationParamsSchema = Type.Object(
  {
    workspaceId: IdentifierSchema,
    projectId: IdentifierSchema,
    conversationId: IdentifierSchema,
  },
  { additionalProperties: false },
);

const ConversationResponseSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    conversation: ConversationSchema,
  },
  { additionalProperties: false },
);

const ConversationListResponseSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    conversations: Type.Array(ConversationSchema),
  },
  { additionalProperties: false },
);

const MessageResponseSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    message: ConversationMessageSchema,
  },
  { additionalProperties: false },
);

const MessageListResponseSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    messages: Type.Array(ConversationMessageSchema),
    pagination: ConversationMessagePaginationSchema,
  },
  { additionalProperties: false },
);

const MessageQuerySchema = Type.Object(
  {
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
    before: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: 2048,
        pattern: "^[A-Za-z0-9_-]+$",
      }),
    ),
  },
  { additionalProperties: false },
);

function serializeConversation(conversation: ConversationRecord) {
  return {
    schemaVersion: CONTRACT_VERSION,
    conversationId: conversation.id,
    workspaceId: conversation.workspaceId,
    projectId: conversation.projectId,
    ...(conversation.title === null ? {} : { title: conversation.title }),
    status: conversation.status,
    createdAt: conversation.createdAt.toISOString(),
    updatedAt: conversation.updatedAt.toISOString(),
  };
}

function serializeMessage(message: ConversationMessageRecord) {
  return {
    schemaVersion: CONTRACT_VERSION,
    messageId: message.id,
    workspaceId: message.workspaceId,
    projectId: message.projectId,
    conversationId: message.conversationId,
    role: message.role,
    content: message.content,
    ...(message.inReplyToMessageId
      ? { inReplyToMessageId: message.inReplyToMessageId }
      : {}),
    createdAt: message.createdAt.toISOString(),
  };
}

function unauthorized(requestId: string) {
  return {
    schemaVersion: CONTRACT_VERSION,
    error: {
      code: "UNAUTHENTICATED" as const,
      message: "Authentication is required.",
      requestId,
    },
  };
}

export function registerConversationRoutes(
  app: FastifyInstance,
  options: ConversationRouteOptions,
): void {
  const routes = app.withTypeProvider<TypeBoxTypeProvider>();

  const actorFor = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<{ actorId: string } | null> => {
    const actor = await options.resolveActor(request);
    if (!actor?.actorId?.trim()) {
      await reply.code(401).send(unauthorized(request.id));
      return null;
    }
    return actor;
  };

  routes.post(
    "/v1/workspaces/:workspaceId/projects/:projectId/conversations",
    {
      schema: {
        tags: ["conversations"],
        summary: "Create a conversation in an authorized project",
        params: ProjectParamsSchema,
        body: CreateConversationInputSchema,
        response: {
          201: ConversationResponseSchema,
          400: ApiErrorEnvelopeSchema,
          401: ApiErrorEnvelopeSchema,
          404: ApiErrorEnvelopeSchema,
          409: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = await actorFor(request, reply);
      if (!actor) return;
      const conversation = await options.service.createConversation(
        actor.actorId,
        request.params.workspaceId,
        request.params.projectId,
        request.body,
      );
      return reply.code(201).send({
        schemaVersion: CONTRACT_VERSION,
        conversation: serializeConversation(conversation),
      });
    },
  );

  routes.get(
    "/v1/workspaces/:workspaceId/projects/:projectId/conversations",
    {
      schema: {
        tags: ["conversations"],
        summary: "List conversations in an authorized project",
        params: ProjectParamsSchema,
        response: {
          200: ConversationListResponseSchema,
          401: ApiErrorEnvelopeSchema,
          404: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = await actorFor(request, reply);
      if (!actor) return;
      const conversations = await options.service.listConversations(
        actor.actorId,
        request.params.workspaceId,
        request.params.projectId,
      );
      return {
        schemaVersion: CONTRACT_VERSION,
        conversations: conversations.map(serializeConversation),
      };
    },
  );

  routes.get(
    "/v1/workspaces/:workspaceId/projects/:projectId/conversations/:conversationId",
    {
      schema: {
        tags: ["conversations"],
        summary: "Get a conversation in its workspace and project scope",
        params: ConversationParamsSchema,
        response: {
          200: ConversationResponseSchema,
          401: ApiErrorEnvelopeSchema,
          404: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = await actorFor(request, reply);
      if (!actor) return;
      const conversation = await options.service.getConversation(
        actor.actorId,
        request.params.workspaceId,
        request.params.projectId,
        request.params.conversationId,
      );
      return {
        schemaVersion: CONTRACT_VERSION,
        conversation: serializeConversation(conversation),
      };
    },
  );

  routes.patch(
    "/v1/workspaces/:workspaceId/projects/:projectId/conversations/:conversationId",
    {
      schema: {
        tags: ["conversations"],
        summary: "Rename an active conversation",
        params: ConversationParamsSchema,
        body: UpdateConversationInputSchema,
        response: {
          200: ConversationResponseSchema,
          400: ApiErrorEnvelopeSchema,
          401: ApiErrorEnvelopeSchema,
          404: ApiErrorEnvelopeSchema,
          409: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = await actorFor(request, reply);
      if (!actor) return;
      const conversation = await options.service.renameConversation(
        actor.actorId,
        request.params.workspaceId,
        request.params.projectId,
        request.params.conversationId,
        request.body.title!,
      );
      return {
        schemaVersion: CONTRACT_VERSION,
        conversation: serializeConversation(conversation),
      };
    },
  );

  routes.get(
    "/v1/workspaces/:workspaceId/projects/:projectId/conversations/:conversationId/messages",
    {
      schema: {
        tags: ["conversations"],
        summary:
          "List the latest messages or load older messages before a cursor",
        params: ConversationParamsSchema,
        querystring: MessageQuerySchema,
        response: {
          200: MessageListResponseSchema,
          400: ApiErrorEnvelopeSchema,
          401: ApiErrorEnvelopeSchema,
          404: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = await actorFor(request, reply);
      if (!actor) return;
      const page = await options.service.listMessages(
        actor.actorId,
        request.params.workspaceId,
        request.params.projectId,
        request.params.conversationId,
        request.query.limit ?? 50,
        request.query.before,
      );
      return {
        schemaVersion: CONTRACT_VERSION,
        messages: page.messages.map(serializeMessage),
        pagination: {
          hasMore: page.hasMore,
          nextCursor: page.nextCursor,
        },
      };
    },
  );

  routes.post(
    "/v1/workspaces/:workspaceId/projects/:projectId/conversations/:conversationId/messages",
    {
      schema: {
        tags: ["conversations"],
        summary: "Append an authenticated user's message",
        params: ConversationParamsSchema,
        body: CreateUserMessageInputSchema,
        response: {
          201: MessageResponseSchema,
          400: ApiErrorEnvelopeSchema,
          401: ApiErrorEnvelopeSchema,
          404: ApiErrorEnvelopeSchema,
          409: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = await actorFor(request, reply);
      if (!actor) return;
      const message = await options.service.createUserMessage(
        actor.actorId,
        request.params.workspaceId,
        request.params.projectId,
        request.params.conversationId,
        request.body,
      );
      return reply.code(201).send({
        schemaVersion: CONTRACT_VERSION,
        message: serializeMessage(message),
      });
    },
  );
}

export { ConversationError };
