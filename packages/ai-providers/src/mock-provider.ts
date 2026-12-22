import { ProviderError } from "./errors.js";
import { throwIfAborted, validateGenerationRequest } from "./validation.js";
import { MAX_GENERATION_TEXT_CHARACTERS } from "./types.js";
import type {
  AiGenerationRequest,
  AiProvider,
  GenerationEvent,
  GenerationResult,
  ModelDescriptor,
  ProviderCallOptions,
  ProviderDescriptor,
} from "./types.js";

export interface MockProviderOptions {
  providerId?: string;
  displayName?: string;
  responseText?: string;
  chunkSize?: number;
  models?: readonly ModelDescriptor[];
}

export class MockProvider implements AiProvider {
  readonly descriptor: ProviderDescriptor;
  readonly #responseText: string;
  readonly #chunkSize: number;
  readonly #models: readonly ModelDescriptor[];

  constructor(options: MockProviderOptions = {}) {
    const providerId = options.providerId ?? "mock";
    this.descriptor = {
      providerId,
      displayName: options.displayName ?? "Deterministic Mock Provider",
      adapterType: "mock",
      capabilities: ["generate", "stream", "json_object"],
    };
    this.#responseText = options.responseText ?? "Mock provider response.";
    this.#chunkSize = Math.max(1, options.chunkSize ?? 12);
    this.#models = options.models ?? [
      {
        providerId,
        modelId: "mock-model",
        displayName: "Mock Model",
        capabilities: ["generate", "stream", "json_object"],
      },
    ];

    if (this.#models.some((model) => model.providerId !== providerId)) {
      throw new ProviderError({
        providerId,
        code: "INVALID_REQUEST",
        message: "Every mock model must belong to the mock provider.",
        retryable: false,
      });
    }
  }

  async listModels(
    options: ProviderCallOptions = {},
  ): Promise<readonly ModelDescriptor[]> {
    throwIfAborted(this.descriptor.providerId, options.signal);
    return this.#models.map((model) => ({ ...model }));
  }

  async generate(
    request: AiGenerationRequest,
    options: ProviderCallOptions = {},
  ): Promise<GenerationResult> {
    validateGenerationRequest(request, this.descriptor.providerId);
    throwIfAborted(this.descriptor.providerId, options.signal);
    if (this.#responseText.length > MAX_GENERATION_TEXT_CHARACTERS) {
      throw new ProviderError({
        providerId: this.descriptor.providerId,
        code: "PROTOCOL_ERROR",
        message: "The mock completion exceeded the maximum output size.",
        retryable: false,
      });
    }

    return {
      requestId: request.requestId ?? crypto.randomUUID(),
      providerId: this.descriptor.providerId,
      modelId: request.modelId,
      text: this.#responseText,
      finishReason: "stop",
      latencyMs: 0,
      completedAt: new Date().toISOString(),
    };
  }

  async *stream(
    request: AiGenerationRequest,
    options: ProviderCallOptions = {},
  ): AsyncIterable<GenerationEvent> {
    const result = await this.generate(request, options);

    for (
      let offset = 0;
      offset < result.text.length;
      offset += this.#chunkSize
    ) {
      throwIfAborted(this.descriptor.providerId, options.signal);
      yield {
        type: "text_delta",
        text: result.text.slice(offset, offset + this.#chunkSize),
      };
    }

    yield { type: "completed", result };
  }
}
