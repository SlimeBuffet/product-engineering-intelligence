import { OpenAiCompatibleProvider } from "./openai-compatible-provider.js";

export interface ProviderEnvironment {
  AI_OPENAI_COMPATIBLE_BASE_URL?: string;
  AI_OPENAI_COMPATIBLE_API_KEY?: string;
  AI_OPENAI_COMPATIBLE_MODELS?: string;
  AI_OPENAI_COMPATIBLE_TIMEOUT_MS?: string;
}

export function createOpenAiCompatibleProviderFromEnvironment(
  environment: ProviderEnvironment,
): OpenAiCompatibleProvider | undefined {
  const baseUrl = environment.AI_OPENAI_COMPATIBLE_BASE_URL?.trim();
  const apiKey = environment.AI_OPENAI_COMPATIBLE_API_KEY?.trim();

  if (!baseUrl && !apiKey) return undefined;
  if (!baseUrl || !apiKey) {
    throw new Error(
      "Both AI_OPENAI_COMPATIBLE_BASE_URL and AI_OPENAI_COMPATIBLE_API_KEY are required.",
    );
  }

  const rawTimeout = environment.AI_OPENAI_COMPATIBLE_TIMEOUT_MS ?? "60000";
  const timeoutMs = Number(rawTimeout);
  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 100 ||
    timeoutMs > 600_000
  ) {
    throw new Error(
      "AI_OPENAI_COMPATIBLE_TIMEOUT_MS must be an integer between 100 and 600000.",
    );
  }

  const modelAllowlist = environment.AI_OPENAI_COMPATIBLE_MODELS
    ?.split(",")
    .map((model) => model.trim())
    .filter(Boolean);

  return new OpenAiCompatibleProvider({
    baseUrl,
    apiKey,
    timeoutMs,
    ...(modelAllowlist && modelAllowlist.length > 0
      ? { modelAllowlist }
      : {}),
  });
}
