import { ProviderError } from "./errors.js";
import {
  createRequestSignal,
  normalizeTransportError,
  throwIfAborted,
  validateGenerationRequest,
} from "./validation.js";
import type {
  AiGenerationRequest,
  AiProvider,
  GenerationEvent,
  GenerationResult,
  GenerationUsage,
  ModelDescriptor,
  ProviderCallOptions,
  ProviderDescriptor,
} from "./types.js";

export interface OpenAiCompatibleProviderOptions {
  baseUrl: string;
  apiKey: string;
  providerId?: string;
  displayName?: string;
  timeoutMs?: number;
  modelAllowlist?: readonly string[];
  fetcher?: typeof fetch;
}

interface RequestContext {
  signal: AbortSignal;
  timeoutSignal: AbortSignal;
  callerSignal?: AbortSignal;
}

const MAX_GENERATION_TEXT_CHARACTERS = 2_000_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("The provider baseUrl must be a valid absolute URL.");
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("The provider baseUrl must use HTTP or HTTPS.");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error(
      "The provider baseUrl must not contain credentials, query parameters, or a fragment.",
    );
  }

  const isLoopback =
    url.hostname === "localhost" ||
    url.hostname === "127.0.0.1" ||
    url.hostname === "[::1]";
  if (url.protocol === "http:" && !isLoopback) {
    throw new Error("Non-loopback provider endpoints must use HTTPS.");
  }

  return url.toString().replace(/\/+$/, "");
}

function parseUsage(value: unknown): GenerationUsage | undefined {
  if (!isRecord(value)) return undefined;

  const inputTokens = value["prompt_tokens"];
  const outputTokens = value["completion_tokens"];
  const totalTokens = value["total_tokens"];
  const usage: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  } = {};

  if (
    typeof inputTokens === "number" &&
    Number.isInteger(inputTokens) &&
    inputTokens >= 0
  ) {
    usage.inputTokens = inputTokens;
  }
  if (
    typeof outputTokens === "number" &&
    Number.isInteger(outputTokens) &&
    outputTokens >= 0
  ) {
    usage.outputTokens = outputTokens;
  }
  if (
    typeof totalTokens === "number" &&
    Number.isInteger(totalTokens) &&
    totalTokens >= 0
  ) {
    usage.totalTokens = totalTokens;
  }

  return Object.keys(usage).length > 0 ? usage : undefined;
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;

  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.round(seconds * 1_000);
  }

  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return undefined;
  return Math.max(0, timestamp - Date.now());
}

export class OpenAiCompatibleProvider implements AiProvider {
  readonly descriptor: ProviderDescriptor;
  readonly #baseUrl: string;
  readonly #apiKey: string;
  readonly #timeoutMs: number;
  readonly #modelAllowlist: ReadonlySet<string> | undefined;
  readonly #fetcher: typeof fetch;

  constructor(options: OpenAiCompatibleProviderOptions) {
    if (!options.apiKey.trim()) {
      throw new Error("An API key is required for this provider.");
    }

    const providerId = options.providerId ?? "openai-compatible";
    const timeoutMs = options.timeoutMs ?? 60_000;
    if (
      !Number.isInteger(timeoutMs) ||
      timeoutMs < 100 ||
      timeoutMs > 600_000
    ) {
      throw new Error("timeoutMs must be an integer between 100 and 600000.");
    }

    this.#baseUrl = normalizeBaseUrl(options.baseUrl);
    this.#apiKey = options.apiKey;
    this.#timeoutMs = timeoutMs;
    this.#modelAllowlist = options.modelAllowlist
      ? new Set(options.modelAllowlist)
      : undefined;
    this.#fetcher = options.fetcher ?? fetch;

    this.descriptor = {
      providerId,
      displayName: options.displayName ?? "OpenAI-compatible API",
      adapterType: "openai-compatible",
      capabilities: ["generate", "stream", "json_object"],
    };
  }

  async listModels(
    options: ProviderCallOptions = {},
  ): Promise<readonly ModelDescriptor[]> {
    throwIfAborted(this.descriptor.providerId, options.signal);
    const context = this.#createRequestContext(options);
    const response = await this.#fetch(
      "models",
      {
        method: "GET",
      },
      context,
    );

    if (!response.ok) {
      throw this.#httpError(response);
    }

    const payload = await this.#readJsonResponse(
      response,
      context,
      "The provider returned invalid model data.",
    );

    if (!isRecord(payload) || !Array.isArray(payload["data"])) {
      throw this.#protocolError("The provider returned an invalid model list.");
    }

    const models: ModelDescriptor[] = [];
    for (const entry of payload["data"]) {
      if (!isRecord(entry) || typeof entry["id"] !== "string") continue;
      const modelId = entry["id"];
      if (this.#modelAllowlist && !this.#modelAllowlist.has(modelId)) continue;

      models.push({
        providerId: this.descriptor.providerId,
        modelId,
        displayName:
          typeof entry["name"] === "string" ? entry["name"] : modelId,
        capabilities: ["generate", "stream", "json_object"],
      });
    }

    return models;
  }

  async generate(
    request: AiGenerationRequest,
    options: ProviderCallOptions = {},
  ): Promise<GenerationResult> {
    validateGenerationRequest(request, this.descriptor.providerId);
    this.#assertModelAllowed(request.modelId);
    throwIfAborted(this.descriptor.providerId, options.signal);

    const startedAt = performance.now();
    const context = this.#createRequestContext(options);
    const response = await this.#fetch(
      "chat/completions",
      {
        method: "POST",
        body: JSON.stringify(this.#completionBody(request, false)),
      },
      context,
    );

    if (!response.ok) {
      throw this.#httpError(response);
    }

    const payload = await this.#readJsonResponse(
      response,
      context,
      "The provider returned an invalid generation response.",
    );

    if (!isRecord(payload) || !Array.isArray(payload["choices"])) {
      throw this.#protocolError("The provider returned an invalid completion.");
    }

    const choice = payload["choices"][0];
    if (!isRecord(choice)) {
      throw this.#protocolError("The provider returned no completion choice.");
    }
    const message = choice["message"];
    if (!isRecord(message) || typeof message["content"] !== "string") {
      throw this.#protocolError(
        "The provider completion did not contain text content.",
      );
    }
    if (message["content"].length > MAX_GENERATION_TEXT_CHARACTERS) {
      throw this.#protocolError(
        "The provider completion exceeded the maximum output size.",
      );
    }

    const result: GenerationResult = {
      requestId:
        request.requestId ??
        (typeof payload["id"] === "string" && payload["id"].length > 0
          ? payload["id"]
          : crypto.randomUUID()),
      providerId: this.descriptor.providerId,
      modelId:
        typeof payload["model"] === "string"
          ? payload["model"]
          : request.modelId,
      text: message["content"],
      finishReason:
        typeof choice["finish_reason"] === "string"
          ? choice["finish_reason"]
          : "stop",
      latencyMs: Math.max(0, performance.now() - startedAt),
      completedAt: new Date().toISOString(),
    };
    const usage = parseUsage(payload["usage"]);
    if (usage) result.usage = usage;
    return result;
  }

  async *stream(
    request: AiGenerationRequest,
    options: ProviderCallOptions = {},
  ): AsyncIterable<GenerationEvent> {
    validateGenerationRequest(request, this.descriptor.providerId);
    this.#assertModelAllowed(request.modelId);
    throwIfAborted(this.descriptor.providerId, options.signal);

    const startedAt = performance.now();
    const context = this.#createRequestContext(options);
    const response = await this.#fetch(
      "chat/completions",
      {
        method: "POST",
        body: JSON.stringify(this.#completionBody(request, true)),
      },
      context,
    );

    if (!response.ok) {
      throw this.#httpError(response);
    }
    if (!response.body) {
      throw this.#protocolError("The provider returned an empty stream.");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const textParts: string[] = [];
    let textLength = 0;
    let usage: GenerationUsage | undefined;
    let finishReason = "stop";
    let responseId: string | undefined;
    let frameData: string[] = [];
    let receivedDone = false;

    const consumeFrame = (lines: string[]): GenerationEvent[] => {
      if (lines.length === 0) return [];
      const data = lines.join("\n").trim();
      if (!data) return [];
      if (data === "[DONE]") {
        receivedDone = true;
        return [];
      }

      let payload: unknown;
      try {
        payload = JSON.parse(data) as unknown;
      } catch (error) {
        throw this.#protocolError(
          "The provider stream contained invalid event data.",
          error,
        );
      }
      if (!isRecord(payload)) {
        throw this.#protocolError("The provider stream event was invalid.");
      }

      if (typeof payload["id"] === "string") responseId = payload["id"];
      const nextUsage = parseUsage(payload["usage"]);
      if (nextUsage) usage = nextUsage;

      const choices = payload["choices"];
      if (!Array.isArray(choices)) return [];
      const choice = choices[0];
      if (!isRecord(choice)) return [];

      if (typeof choice["finish_reason"] === "string") {
        finishReason = choice["finish_reason"];
      }
      const delta = choice["delta"];
      if (!isRecord(delta) || typeof delta["content"] !== "string") {
        return [];
      }

      const text = delta["content"];
      if (!text) return [];
      textLength += text.length;
      if (textLength > MAX_GENERATION_TEXT_CHARACTERS) {
        throw this.#protocolError(
          "The provider stream exceeded the maximum output size.",
        );
      }
      textParts.push(text);
      return [{ type: "text_delta", text }];
    };

    try {
      let streamClosed = false;
      while (!streamClosed && !receivedDone) {
        let readResult: ReadableStreamReadResult<Uint8Array>;
        try {
          readResult = await reader.read();
        } catch (error) {
          throw normalizeTransportError(
            this.descriptor.providerId,
            error,
            context.timeoutSignal,
            context.callerSignal,
          );
        }

        const decoded = decoder.decode(readResult.value, {
          stream: !readResult.done,
        });
        let buffer = decoded;
        if (frameData.length > 0) {
          buffer = frameData.join("\n") + "\n" + buffer;
          frameData = [];
        }

        const lines = buffer.split(/\r?\n/);
        const trailing = lines.pop() ?? "";
        if (readResult.done) {
          if (trailing) lines.push(trailing);
        } else if (trailing) {
          frameData.push(trailing);
        }

        for (const line of lines) {
          if (line === "") {
            for (const event of consumeFrame(frameData)) yield event;
            frameData = [];
            if (receivedDone) break;
          } else if (line.startsWith("data:")) {
            frameData.push(line.slice(5).trimStart());
          }
        }

        if (readResult.done) {
          streamClosed = true;
          if (frameData.length > 0) {
            for (const event of consumeFrame(frameData)) yield event;
            frameData = [];
          }
        }
      }

      if (!receivedDone) {
        throw this.#protocolError(
          "The provider stream ended before its completion marker.",
        );
      }

      const result: GenerationResult = {
        requestId: request.requestId ?? responseId ?? crypto.randomUUID(),
        providerId: this.descriptor.providerId,
        modelId: request.modelId,
        text: textParts.join(""),
        finishReason,
        latencyMs: Math.max(0, performance.now() - startedAt),
        completedAt: new Date().toISOString(),
      };
      if (usage) result.usage = usage;
      yield { type: "completed", result };
    } finally {
      try {
        await reader.cancel();
      } catch {
        // The stream may already be closed or aborted.
      }
      reader.releaseLock();
    }
  }

  #createRequestContext(options: ProviderCallOptions): RequestContext {
    const signals = createRequestSignal(this.#timeoutMs, options.signal);
    return {
      ...signals,
      ...(options.signal ? { callerSignal: options.signal } : {}),
    };
  }

  #completionBody(
    request: AiGenerationRequest,
    streaming: boolean,
  ): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model: request.modelId,
      messages: request.messages,
      stream: streaming,
    };
    if (request.temperature !== undefined) {
      body["temperature"] = request.temperature;
    }
    if (request.maxOutputTokens !== undefined) {
      body["max_tokens"] = request.maxOutputTokens;
    }
    if (request.responseFormat?.type === "json_object") {
      body["response_format"] = { type: "json_object" };
    }
    if (streaming) {
      body["stream_options"] = { include_usage: true };
    }
    return body;
  }

  async #fetch(
    path: string,
    init: RequestInit,
    context: RequestContext,
  ): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${this.#apiKey}`);
    headers.set("Accept", "application/json");
    if (init.body !== undefined) {
      headers.set("Content-Type", "application/json");
    }

    try {
      return await this.#fetcher(new URL(path, `${this.#baseUrl}/`), {
        ...init,
        headers,
        signal: context.signal,
        redirect: "error",
      });
    } catch (error) {
      throw normalizeTransportError(
        this.descriptor.providerId,
        error,
        context.timeoutSignal,
        context.callerSignal,
      );
    }
  }

  async #readJsonResponse(
    response: Response,
    context: RequestContext,
    invalidMessage: string,
  ): Promise<unknown> {
    try {
      return await response.json();
    } catch (error) {
      if (context.signal.aborted) {
        throw normalizeTransportError(
          this.descriptor.providerId,
          error,
          context.timeoutSignal,
          context.callerSignal,
        );
      }

      throw this.#protocolError(invalidMessage, error);
    }
  }

  #httpError(response: Response): ProviderError {
    let code: ConstructorParameters<typeof ProviderError>[0]["code"] =
      "PROVIDER_ERROR";
    let retryable = false;

    if (response.status === 401 || response.status === 403) {
      code = "AUTHENTICATION";
    } else if (response.status === 429) {
      code = "RATE_LIMITED";
      retryable = true;
    } else if (response.status === 408 || response.status === 504) {
      code = "TIMEOUT";
      retryable = true;
    } else if (response.status >= 500) {
      code = "UNAVAILABLE";
      retryable = true;
    } else if (response.status === 400 || response.status === 422) {
      code = "INVALID_REQUEST";
    }

    const retryAfterMs = parseRetryAfter(response.headers.get("retry-after"));
    return new ProviderError({
      providerId: this.descriptor.providerId,
      code,
      message: `The provider request failed with HTTP ${response.status}.`,
      retryable,
      statusCode: response.status,
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
    });
  }

  #protocolError(message: string, cause?: unknown): ProviderError {
    return new ProviderError({
      providerId: this.descriptor.providerId,
      code: "PROTOCOL_ERROR",
      message,
      retryable: false,
      ...(cause !== undefined ? { cause } : {}),
    });
  }

  #assertModelAllowed(modelId: string): void {
    if (this.#modelAllowlist && !this.#modelAllowlist.has(modelId)) {
      throw new ProviderError({
        providerId: this.descriptor.providerId,
        code: "INVALID_REQUEST",
        message: "The requested model is not enabled for this provider.",
        retryable: false,
      });
    }
  }
}
