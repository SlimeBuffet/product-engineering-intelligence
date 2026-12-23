import { setTimeout as delay } from "node:timers/promises";

import {
  createOpenAiCompatibleProviderFromEnvironment,
  generateStructuredOutput,
  isProviderError,
  StructuredOutputError,
  type AiGenerationRequest,
  type AiMessage,
  type AiProvider,
} from "@pei/ai-providers";
import {
  PRODUCT_LIFECYCLE_VERSION,
  PRODUCT_STAGE_SCHEMAS,
  StageReviewSchema,
} from "@pei/contracts";
import type { StageGenerator } from "@pei/domain";

const MAX_TRANSIENT_RETRIES = 2;
const MAX_RETRY_WAIT_MS = 60_000;

async function generateWithRetry(
  provider: AiProvider,
  request: AiGenerationRequest,
) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await provider.generate(request);
    } catch (error) {
      const transient =
        isProviderError(error) &&
        ["RATE_LIMITED", "UNAVAILABLE", "NETWORK_ERROR"].includes(error.code);
      const wait = isProviderError(error)
        ? (error.retryAfterMs ?? 2_000 * 2 ** attempt)
        : 0;
      if (
        transient &&
        attempt < MAX_TRANSIENT_RETRIES &&
        wait <= MAX_RETRY_WAIT_MS
      ) {
        await delay(wait);
        continue;
      }
      if (isProviderError(error) && error.statusCode) {
        throw new Error(
          `The AI provider replied with HTTP ${error.statusCode}. ${error.message}`,
          { cause: error },
        );
      }
      throw error;
    }
  }
}

/** Runs stage prompts on any configured provider, with bounded schema repair. */
export function createStageGenerator(
  provider: AiProvider,
  modelId: string,
  options: { maxOutputTokens?: number } = {},
): StageGenerator {
  const { providerId } = provider.descriptor;
  return {
    async generate(prompt) {
      try {
        const result = await generateStructuredOutput({
          schema:
            prompt.output === "review"
              ? StageReviewSchema
              : PRODUCT_STAGE_SCHEMAS[prompt.stage],
          schemaVersion: PRODUCT_LIFECYCLE_VERSION,
          generate: async ({ previousOutput, previousIssues }) => {
            const messages: AiMessage[] = [
              { role: "system", content: prompt.system },
              { role: "user", content: prompt.user },
            ];
            if (previousOutput?.trim()) {
              messages.push({ role: "assistant", content: previousOutput });
            }
            if (previousIssues) {
              messages.push({
                role: "user",
                content: `The reply was rejected. Return the full corrected JSON object. Problems: ${JSON.stringify(previousIssues)}`,
              });
            }
            const reply = await generateWithRetry(provider, {
              providerId,
              modelId,
              messages,
              responseFormat: { type: "json_object" },
              ...options,
            });
            if (reply.finishReason === "length") {
              throw new Error(
                "The model stopped before finishing the document. Raise PEI_MAX_OUTPUT_TOKENS or use a model with a larger output limit.",
              );
            }
            return reply;
          },
        });
        return {
          content: result.value,
          producedBy: { kind: "model", name: `${providerId}/${modelId}` },
        };
      } catch (error) {
        if (!(error instanceof StructuredOutputError)) throw error;
        const problems = error.issues
          .slice(0, 5)
          .map((issue) => `${issue.path}: ${issue.message}`)
          .join("; ");
        throw new Error(`${error.message}${problems ? ` ${problems}` : ""}`, {
          cause: error,
        });
      }
    },
  };
}

export function createGeneratorFromEnvironment(
  environment: NodeJS.ProcessEnv,
): StageGenerator {
  const provider = createOpenAiCompatibleProviderFromEnvironment({
    ...environment,
    // Whole documents take longer than chat replies.
    AI_OPENAI_COMPATIBLE_TIMEOUT_MS:
      environment["AI_OPENAI_COMPATIBLE_TIMEOUT_MS"]?.trim() || "300000",
  });
  const modelId = environment["PEI_MODEL"]?.trim();
  if (!provider || !modelId) {
    throw new Error(
      "Set AI_OPENAI_COMPATIBLE_BASE_URL, AI_OPENAI_COMPATIBLE_API_KEY and PEI_MODEL, or copy the prompt into any AI chat and import the reply.",
    );
  }
  const limit = environment["PEI_MAX_OUTPUT_TOKENS"]?.trim();
  if (limit && !/^[1-9]\d{0,5}$/.test(limit)) {
    throw new Error("PEI_MAX_OUTPUT_TOKENS must be a positive whole number.");
  }
  return createStageGenerator(
    provider,
    modelId,
    limit ? { maxOutputTokens: Number(limit) } : {},
  );
}
