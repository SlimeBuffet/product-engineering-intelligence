import {
  createOpenAiCompatibleProviderFromEnvironment,
  generateStructuredOutput,
  type AiMessage,
  type AiProvider,
} from "@pei/ai-providers";
import {
  PRODUCT_LIFECYCLE_VERSION,
  PRODUCT_STAGE_SCHEMAS,
} from "@pei/contracts";
import type { StageGenerator } from "@pei/domain";

/** Runs stage prompts on any configured provider, with bounded schema repair. */
export function createStageGenerator(
  provider: AiProvider,
  modelId: string,
): StageGenerator {
  const { providerId } = provider.descriptor;
  return {
    async generate(prompt) {
      const result = await generateStructuredOutput({
        schema: PRODUCT_STAGE_SCHEMAS[prompt.stage],
        schemaVersion: PRODUCT_LIFECYCLE_VERSION,
        generate: ({ previousOutput, previousIssues }) => {
          const messages: AiMessage[] = [
            { role: "system", content: prompt.system },
            { role: "user", content: prompt.user },
          ];
          if (previousOutput?.trim() && previousOutput.length <= 100_000) {
            messages.push({ role: "assistant", content: previousOutput });
          }
          if (previousIssues) {
            messages.push({
              role: "user",
              content: `The reply was rejected. Return the full corrected JSON object. Problems: ${JSON.stringify(previousIssues)}`,
            });
          }
          return provider.generate({
            providerId,
            modelId,
            messages,
            responseFormat: { type: "json_object" },
          });
        },
      });
      return {
        content: result.value,
        producedBy: { kind: "model", name: `${providerId}/${modelId}` },
      };
    },
  };
}

export function createGeneratorFromEnvironment(
  environment: NodeJS.ProcessEnv,
): StageGenerator {
  const provider = createOpenAiCompatibleProviderFromEnvironment({
    // Whole documents take longer than chat replies.
    AI_OPENAI_COMPATIBLE_TIMEOUT_MS: "300000",
    ...environment,
  });
  const modelId = environment["PEI_MODEL"]?.trim();
  if (!provider || !modelId) {
    throw new Error(
      "Set AI_OPENAI_COMPATIBLE_BASE_URL, AI_OPENAI_COMPATIBLE_API_KEY and PEI_MODEL, or use the import command.",
    );
  }
  return createStageGenerator(provider, modelId);
}
