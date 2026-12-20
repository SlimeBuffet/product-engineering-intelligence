import { ProviderError } from "./errors.js";
import type {
  AiProvider,
  ModelDescriptor,
  ProviderCallOptions,
  ProviderDescriptor,
} from "./types.js";

export class ProviderRegistry {
  readonly #providers = new Map<string, AiProvider>();

  register(provider: AiProvider): void {
    const providerId = provider.descriptor.providerId;
    if (this.#providers.has(providerId)) {
      throw new ProviderError({
        providerId,
        code: "INVALID_REQUEST",
        message: "A provider with this providerId is already registered.",
        retryable: false,
      });
    }

    this.#providers.set(providerId, provider);
  }

  get(providerId: string): AiProvider {
    const provider = this.#providers.get(providerId);
    if (!provider) {
      throw new ProviderError({
        providerId,
        code: "INVALID_REQUEST",
        message: "The requested provider is not registered.",
        retryable: false,
      });
    }
    return provider;
  }

  listProviders(): readonly ProviderDescriptor[] {
    return [...this.#providers.values()].map(
      (provider) => provider.descriptor,
    );
  }

  async listModels(
    providerId: string,
    options?: ProviderCallOptions,
  ): Promise<readonly ModelDescriptor[]> {
    return this.get(providerId).listModels(options);
  }
}
