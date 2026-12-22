import Type from "typebox";
import Value from "typebox/value";
export const CONTRACT_VERSION = "v1" as const;
const identifierPattern = "^[a-zA-Z0-9][a-zA-Z0-9._:-]*$";
const utcTimestampPattern =
  "^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])T([01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d\\.\\d{3}Z$";
export const IdentifierSchema = Type.String({
  minLength: 1,
  maxLength: 128,
  pattern: identifierPattern,
});
export const UtcTimestampSchema = Type.Refine(
  Type.String({ pattern: utcTimestampPattern }),
  (value: string) => {
    const milliseconds = Date.parse(value);
    return (
      Number.isFinite(milliseconds) &&
      new Date(milliseconds).toISOString() === value
    );
  },
  () => "Expected a valid UTC ISO-8601 timestamp with millisecond precision",
);
export const WorkspaceRefSchema = Type.Object(
  {
    workspaceId: IdentifierSchema,
  },
  { additionalProperties: false },
);
export const ProjectRefSchema = Type.Object(
  {
    workspaceId: IdentifierSchema,
    projectId: IdentifierSchema,
  },
  { additionalProperties: false },
);
export const PaginationQuerySchema = Type.Object(
  {
    limit: Type.Integer({ minimum: 1, maximum: 100 }),
    cursor: Type.Optional(Type.String({ minLength: 1, maxLength: 512 })),
  },
  { additionalProperties: false },
);
export const ValidationIssueSchema = Type.Object(
  {
    path: Type.String({ minLength: 1, maxLength: 512 }),
    message: Type.String({ minLength: 1, maxLength: 500 }),
    code: Type.Optional(Type.String({ minLength: 1, maxLength: 80 })),
  },
  { additionalProperties: false },
);
export const ApiErrorCodeSchema = Type.Union([
  Type.Literal("VALIDATION_ERROR"),
  Type.Literal("UNAUTHENTICATED"),
  Type.Literal("FORBIDDEN"),
  Type.Literal("NOT_FOUND"),
  Type.Literal("CONFLICT"),
  Type.Literal("RATE_LIMITED"),
  Type.Literal("SERVICE_UNAVAILABLE"),
  Type.Literal("INTERNAL_ERROR"),
]);
export const ApiErrorEnvelopeSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    error: Type.Object(
      {
        code: ApiErrorCodeSchema,
        message: Type.String({ minLength: 1, maxLength: 500 }),
        requestId: IdentifierSchema,
        issues: Type.Optional(
          Type.Array(ValidationIssueSchema, { maxItems: 100 }),
        ),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);
export const DomainEventEnvelopeSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    eventId: IdentifierSchema,
    eventType: Type.String({ minLength: 1, maxLength: 120 }),
    occurredAt: UtcTimestampSchema,
    workspace: WorkspaceRefSchema,
    project: Type.Optional(ProjectRefSchema),
    aggregateType: Type.String({ minLength: 1, maxLength: 80 }),
    aggregateId: IdentifierSchema,
    correlationId: IdentifierSchema,
    causationId: Type.Optional(IdentifierSchema),
    payload: Type.Record(Type.String(), Type.Unknown()),
  },
  { additionalProperties: false },
);
export const OutboxEnvelopeSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    messageId: IdentifierSchema,
    event: DomainEventEnvelopeSchema,
    enqueuedAt: UtcTimestampSchema,
    attempt: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type DomainEventEnvelope = Type.Static<typeof DomainEventEnvelopeSchema>;
export type OutboxEnvelope = Type.Static<typeof OutboxEnvelopeSchema>;
export const ProjectCreatedEventPayloadSchema = Type.Object(
  {
    workspaceId: IdentifierSchema,
    projectId: IdentifierSchema,
  },
  { additionalProperties: false },
);

export const ProjectUpdatedEventPayloadSchema = Type.Object(
  {
    workspaceId: IdentifierSchema,
    projectId: IdentifierSchema,
    changedFields: Type.Array(
      Type.Union([
        Type.Literal("name"),
        Type.Literal("description"),
        Type.Literal("status"),
      ]),
      { minItems: 1, uniqueItems: true },
    ),
  },
  { additionalProperties: false },
);

export const ProjectRepositoryLinkedEventPayloadSchema = Type.Object(
  {
    workspaceId: IdentifierSchema,
    projectId: IdentifierSchema,
    repositoryId: IdentifierSchema,
  },
  { additionalProperties: false },
);

export type ProjectCreatedEventPayload = Type.Static<
  typeof ProjectCreatedEventPayloadSchema
>;
export type ProjectUpdatedEventPayload = Type.Static<
  typeof ProjectUpdatedEventPayloadSchema
>;
export type ProjectRepositoryLinkedEventPayload = Type.Static<
  typeof ProjectRepositoryLinkedEventPayloadSchema
>;

export const ArtifactKindSchema = Type.Union([
  Type.Literal("PRODUCT_BRIEF"),
  Type.Literal("PRD"),
  Type.Literal("REQUIREMENTS"),
  Type.Literal("ARCHITECTURE"),
  Type.Literal("UX_SPEC"),
  Type.Literal("DESIGN_SYSTEM"),
  Type.Literal("TASK_PACKAGE"),
  Type.Literal("SOURCE_CODE"),
  Type.Literal("TEST_EVIDENCE"),
  Type.Literal("OTHER"),
]);
export const ArtifactRefSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    workspaceId: IdentifierSchema,
    projectId: IdentifierSchema,
    artifactId: IdentifierSchema,
    revisionId: IdentifierSchema,
    kind: ArtifactKindSchema,
    revision: Type.Integer({ minimum: 1 }),
    createdAt: UtcTimestampSchema,
  },
  { additionalProperties: false },
);
export const TaskLifecycleStatusSchema = Type.Union([
  Type.Literal("proposed"),
  Type.Literal("ready"),
  Type.Literal("queued"),
  Type.Literal("running"),
  Type.Literal("blocked"),
  Type.Literal("in_review"),
  Type.Literal("accepted"),
  Type.Literal("rejected"),
  Type.Literal("cancelled"),
  Type.Literal("failed"),
]);
export const TaskRefSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    workspaceId: IdentifierSchema,
    projectId: IdentifierSchema,
    taskId: IdentifierSchema,
    status: TaskLifecycleStatusSchema,
  },
  { additionalProperties: false },
);
export const AgentExecutionStatusSchema = Type.Union([
  Type.Literal("completed"),
  Type.Literal("failed"),
  Type.Literal("cancelled"),
]);
export const AgentEvidenceSchema = Type.Object(
  {
    kind: Type.Union([
      Type.Literal("test"),
      Type.Literal("build"),
      Type.Literal("screenshot"),
      Type.Literal("log"),
      Type.Literal("review"),
      Type.Literal("other"),
    ]),
    uri: Type.String({ minLength: 1, maxLength: 2048 }),
    description: Type.Optional(Type.String({ maxLength: 280 })),
    sha256: Type.Optional(Type.String({ pattern: "^[a-fA-F0-9]{64}$" })),
  },
  { additionalProperties: false },
);
export const AgentResultEnvelopeSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    taskId: IdentifierSchema,
    attempt: Type.Integer({ minimum: 1 }),
    status: AgentExecutionStatusSchema,
    summary: Type.String({ minLength: 1, maxLength: 4000 }),
    completedAt: UtcTimestampSchema,
    artifacts: Type.Array(ArtifactRefSchema, { maxItems: 100 }),
    evidence: Type.Array(AgentEvidenceSchema, { maxItems: 500 }),
    provider: Type.Object(
      {
        providerId: Type.String({ minLength: 1, maxLength: 120 }),
        modelId: Type.String({ minLength: 1, maxLength: 160 }),
      },
      { additionalProperties: false },
    ),
    usage: Type.Optional(
      Type.Object(
        {
          inputTokens: Type.Optional(Type.Integer({ minimum: 0 })),
          outputTokens: Type.Optional(Type.Integer({ minimum: 0 })),
          estimatedCostMicros: Type.Optional(Type.Integer({ minimum: 0 })),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

export const WorkspaceRoleSchema = Type.Union([
  Type.Literal("owner"),
  Type.Literal("admin"),
  Type.Literal("member"),
]);

export const WorkspaceStatusSchema = Type.Union([
  Type.Literal("active"),
  Type.Literal("suspended"),
]);

export const ProjectStatusSchema = Type.Union([
  Type.Literal("active"),
  Type.Literal("archived"),
]);

export const RepositoryProviderSchema = Type.Literal("github");

export const SlugSchema = Type.String({
  minLength: 2,
  maxLength: 64,
  pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$",
});

export const WorkspaceSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    workspaceId: IdentifierSchema,
    name: Type.String({ minLength: 1, maxLength: 120 }),
    slug: SlugSchema,
    status: WorkspaceStatusSchema,
    createdAt: UtcTimestampSchema,
    updatedAt: UtcTimestampSchema,
  },
  { additionalProperties: false },
);

export const WorkspaceMembershipSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    workspaceId: IdentifierSchema,
    actorId: IdentifierSchema,
    role: WorkspaceRoleSchema,
    createdAt: UtcTimestampSchema,
  },
  { additionalProperties: false },
);

export const ProjectSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    workspaceId: IdentifierSchema,
    projectId: IdentifierSchema,
    name: Type.String({ minLength: 1, maxLength: 120 }),
    slug: SlugSchema,
    description: Type.Optional(Type.String({ maxLength: 2000 })),
    status: ProjectStatusSchema,
    createdAt: UtcTimestampSchema,
    updatedAt: UtcTimestampSchema,
  },
  { additionalProperties: false },
);

export const ProjectRepositorySchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    workspaceId: IdentifierSchema,
    projectId: IdentifierSchema,
    repositoryId: IdentifierSchema,
    provider: RepositoryProviderSchema,
    repositoryUrl: Type.String({ minLength: 1, maxLength: 512 }),
    externalId: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
    defaultBranch: Type.Optional(Type.String({ minLength: 1, maxLength: 255 })),
    createdAt: UtcTimestampSchema,
  },
  { additionalProperties: false },
);

export const CreateWorkspaceInputSchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 120 }),
    slug: SlugSchema,
  },
  { additionalProperties: false },
);

export const CreateProjectInputSchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 120 }),
    slug: SlugSchema,
    description: Type.Optional(Type.String({ maxLength: 2000 })),
  },
  { additionalProperties: false },
);

export const UpdateProjectInputSchema = Type.Object(
  {
    name: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
    description: Type.Optional(Type.String({ maxLength: 2000 })),
    status: Type.Optional(ProjectStatusSchema),
  },
  { additionalProperties: false, minProperties: 1 },
);

export const LinkProjectRepositoryInputSchema = Type.Object(
  {
    repositoryUrl: Type.String({ minLength: 1, maxLength: 512 }),
    externalId: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
    defaultBranch: Type.Optional(Type.String({ minLength: 1, maxLength: 255 })),
  },
  { additionalProperties: false },
);

export class ContractValidationError extends Error {
  readonly issues: readonly string[];
  constructor(issues: readonly string[]) {
    super("Payload does not satisfy the declared contract.");
    this.name = "ContractValidationError";
    this.issues = issues;
  }
}
export function parseContract<T extends Type.TSchema>(
  schema: T,
  input: unknown,
): Type.Static<T> {
  if (!Value.Check(schema, input)) {
    const issues = Array.from(Value.Errors(schema, input), (error) => {
      const location =
        "path" in error && typeof error.path === "string" ? error.path : "/";
      return location + ": " + error.message;
    });
    throw new ContractValidationError(issues);
  }
  return input as Type.Static<T>;
}

// Conversation and message contracts. User-facing write inputs deliberately
// omit role and resource scope; handlers derive those from the authenticated
// actor and route context instead of trusting caller-supplied authority.
export const ConversationStatusSchema = Type.Union([
  Type.Literal("active"),
  Type.Literal("archived"),
]);

export const ConversationMessageRoleSchema = Type.Union([
  Type.Literal("user"),
  Type.Literal("assistant"),
  Type.Literal("tool"),
]);

export const ConversationRefSchema = Type.Object(
  {
    workspaceId: IdentifierSchema,
    projectId: IdentifierSchema,
    conversationId: IdentifierSchema,
  },
  { additionalProperties: false },
);

export const ConversationSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    conversationId: IdentifierSchema,
    workspaceId: IdentifierSchema,
    projectId: IdentifierSchema,
    title: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
    status: ConversationStatusSchema,
    createdAt: UtcTimestampSchema,
    updatedAt: UtcTimestampSchema,
  },
  { additionalProperties: false },
);

export const ConversationMessageSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    messageId: IdentifierSchema,
    workspaceId: IdentifierSchema,
    projectId: IdentifierSchema,
    conversationId: IdentifierSchema,
    role: ConversationMessageRoleSchema,
    content: Type.String({ minLength: 1, maxLength: 40_000 }),
    inReplyToMessageId: Type.Optional(IdentifierSchema),
    createdAt: UtcTimestampSchema,
  },
  { additionalProperties: false },
);

export const ConversationMessagePaginationSchema = Type.Object(
  {
    hasMore: Type.Boolean(),
    nextCursor: Type.Union([
      Type.String({ minLength: 1, maxLength: 2048 }),
      Type.Null(),
    ]),
  },
  { additionalProperties: false },
);

export const CreateConversationInputSchema = Type.Object(
  {
    title: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
  },
  { additionalProperties: false },
);

export const CreateUserMessageInputSchema = Type.Object(
  {
    content: Type.String({ minLength: 1, maxLength: 40_000 }),
    // A caller-generated key lets the server deduplicate safe client retries.
    clientMessageId: Type.Optional(IdentifierSchema),
  },
  { additionalProperties: false },
);

export const UpdateConversationInputSchema = Type.Object(
  {
    title: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
  },
  { additionalProperties: false, minProperties: 1 },
);

export type Conversation = Type.Static<typeof ConversationSchema>;
export type ConversationMessage = Type.Static<typeof ConversationMessageSchema>;

export type ConversationMessagePagination = Type.Static<
  typeof ConversationMessagePaginationSchema
>;
