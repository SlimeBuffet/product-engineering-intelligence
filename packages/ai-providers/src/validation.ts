import Value from "typebox/value";

import { ProviderError } from "./errors.js";
import {
  AiGenerationRequestSchema,
  type AiGenerationRequest,
} from "./types.js";

export function validateGenerationRequest(
  input: unknown,
  expectedProviderId: string,
): asserts input is AiGenerationRequest {
  if (!Value.Check(AiGenerationRequestSchema, input)) {
    throw new ProviderError({
      providerId: expectedProviderId,
      code: "INVALID_REQUEST",
      message: "The generation request does not satisfy the provider contract.",
      retryable: false,
    });
  }

  if (input.providerId !== expectedProviderId) {
    throw new ProviderError({
      providerId: expectedProviderId,
      code: "INVALID_REQUEST",
      message: "The request providerId does not match the selected provider.",
      retryable: false,
    });
  }
}

export function throwIfAborted(
  providerId: string,
  signal?: AbortSignal,
): void {
  if (signal?.aborted) {
    throw new ProviderError({
      providerId,
      code: "CANCELLED",
      message: "The provider operation was cancelled.",
      retryable: false,
    });
  }
}

export function createRequestSignal(
  timeoutMs: number,
  callerSignal?: AbortSignal,
): { signal: AbortSignal; timeoutSignal: AbortSignal } {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return {
    signal: callerSignal
      ? AbortSignal.any([callerSignal, timeoutSignal])
      : timeoutSignal,
    timeoutSignal,
  };
}

export function normalizeTransportError(
  providerId: string,
  error: unknown,
  timeoutSignal: AbortSignal,
  callerSignal?: AbortSignal,
): ProviderError {
  if (callerSignal?.aborted) {
    return new ProviderError({
      providerId,
      code: "CANCELLED",
      message: "The provider operation was cancelled.",
      retryable: false,
      cause: error,
    });
  }

  if (timeoutSignal.aborted) {
    return new ProviderError({
      providerId,
      code: "TIMEOUT",
      message: "The provider operation exceeded its time limit.",
      retryable: true,
      cause: error,
    });
  }

  if (error instanceof ProviderError) {
    return error;
  }

  return new ProviderError({
    providerId,
    code: "NETWORK_ERROR",
    message: "The provider could not be reached.",
    retryable: true,
    cause: error,
  });
}
