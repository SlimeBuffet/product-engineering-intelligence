import Type from "typebox";

export const MAX_GENERATION_TEXT_CHARACTERS = 2_000_000;

export const AiMessageSchema = Type.Object(
  {
    role: Type.Union([
      Type.Literal("system"),
      Type.Literal("user"),
      Type.Literal("assistant"),
    ]),
    content: Type.String({ minLength: 1, maxLength: 1_000_000 }),
  },
  { additionalProperties: false },
);

export const AiGenerationRequestSchema = Type.Object(
  {
    requestId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
    providerId: Type.String({ minLength: 1, maxLength: 120 }),
    modelId: Type.String({ minLength: 1, maxLength: 160 }),
    messages: Type.Array(AiMessageSchema, { minItems: 1, maxItems: 1_000 }),
    temperature: Type.Optional(Type.Number({ minimum: 0, maximum: 2 })),
    maxOutputTokens: Type.Optional(
      Type.Integer({ minimum: 1, maximum: 131_072 }),
    ),
    responseFormat: Type.Optional(
      Type.Object(
        {
          type: Type.Literal("json_object"),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

export const ModelCapabilitySchema = Type.Union([
  Type.Literal("generate"),
  Type.Literal("stream"),
  Type.Literal("json_object"),
]);

export const ModelDescriptorSchema = Type.Object(
  {
    providerId: Type.String({ minLength: 1, maxLength: 120 }),
    modelId: Type.String({ minLength: 1, maxLength: 160 }),
    displayName: Type.Optional(Type.String({ maxLength: 200 })),
    capabilities: Type.Array(ModelCapabilitySchema, { uniqueItems: true }),
    contextWindowTokens: Type.Optional(
      Type.Integer({ minimum: 1, maximum: 10_000_000 }),
    ),
    maxOutputTokens: Type.Optional(
      Type.Integer({ minimum: 1, maximum: 131_072 }),
    ),
  },
  { additionalProperties: false },
);

export const ProviderDescriptorSchema = Type.Object(
  {
    providerId: Type.String({ minLength: 1, maxLength: 120 }),
    displayName: Type.String({ minLength: 1, maxLength: 200 }),
    adapterType: Type.Union([
      Type.Literal("mock"),
      Type.Literal("openai-compatible"),
    ]),
    capabilities: Type.Array(ModelCapabilitySchema, { uniqueItems: true }),
  },
  { additionalProperties: false },
);

export const GenerationUsageSchema = Type.Object(
  {
    inputTokens: Type.Optional(Type.Integer({ minimum: 0 })),
    outputTokens: Type.Optional(Type.Integer({ minimum: 0 })),
    totalTokens: Type.Optional(Type.Integer({ minimum: 0 })),
  },
  { additionalProperties: false },
);

export const GenerationResultSchema = Type.Object(
  {
    requestId: Type.String({ minLength: 1, maxLength: 128 }),
    providerId: Type.String({ minLength: 1, maxLength: 120 }),
    modelId: Type.String({ minLength: 1, maxLength: 160 }),
    text: Type.String({ maxLength: MAX_GENERATION_TEXT_CHARACTERS }),
    finishReason: Type.String({ minLength: 1, maxLength: 100 }),
    latencyMs: Type.Number({ minimum: 0 }),
    completedAt: Type.String({ minLength: 20, maxLength: 40 }),
    usage: Type.Optional(GenerationUsageSchema),
  },
  { additionalProperties: false },
);

export const GenerationEventSchema = Type.Union([
  Type.Object(
    {
      type: Type.Literal("text_delta"),
      text: Type.String(),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      type: Type.Literal("completed"),
      result: GenerationResultSchema,
    },
    { additionalProperties: false },
  ),
]);

export type AiMessage = Type.Static<typeof AiMessageSchema>;
export type AiGenerationRequest = Type.Static<typeof AiGenerationRequestSchema>;
export type ModelCapability = Type.Static<typeof ModelCapabilitySchema>;
export type ModelDescriptor = Type.Static<typeof ModelDescriptorSchema>;
export type ProviderDescriptor = Type.Static<typeof ProviderDescriptorSchema>;
export type GenerationUsage = Type.Static<typeof GenerationUsageSchema>;
export type GenerationResult = Type.Static<typeof GenerationResultSchema>;
export type GenerationEvent = Type.Static<typeof GenerationEventSchema>;

export interface ProviderCallOptions {
  signal?: AbortSignal;
}

export interface AiProvider {
  readonly descriptor: ProviderDescriptor;
  listModels(
    options?: ProviderCallOptions,
  ): Promise<readonly ModelDescriptor[]>;
  generate(
    request: AiGenerationRequest,
    options?: ProviderCallOptions,
  ): Promise<GenerationResult>;
  stream(
    request: AiGenerationRequest,
    options?: ProviderCallOptions,
  ): AsyncIterable<GenerationEvent>;
}
