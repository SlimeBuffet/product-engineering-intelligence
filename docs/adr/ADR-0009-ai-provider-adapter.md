# ADR-0009: AI provider adapter boundary

- Status: Proposed pending a green CI run and maintainer review
- Date: 2026-12-20
- Decision owners: Project maintainers
- Scope: Provider adapter contract, HTTP transport, and model generation
- Related task: BASE-012

## Context

Product and domain modules need model discovery, text generation, streaming, structured output, cancellation, and normalized usage/error metadata. They must not import vendor SDKs or depend on provider-specific response objects.

The initial platform needs a working adapter for CI and local development without requiring a paid model endpoint. It also needs one configurable real HTTP adapter so the contract is exercised against a provider-compatible transport.

## Decision

Introduce `@pei/ai-providers` as an infrastructure adapter package with:

- A provider-neutral `AiProvider` interface for model discovery, generation, and streaming.
- Shared descriptors for providers, models, capabilities, generation results, usage, and streaming events.
- Stable `ProviderError` codes for invalid requests, authentication, rate limits, availability, timeout, cancellation, network failures, protocol errors, and provider failures.
- A deterministic `MockProvider` that requires no external service.
- An `OpenAiCompatibleProvider` implemented with Node's built-in `fetch`, rather than a vendor SDK.
- A registry that resolves providers by stable provider ID.
- Server-side environment configuration for endpoint, API key, optional model allowlist, and timeout.

The initial generation contract supports text messages and JSON-object response mode. Streaming uses server-sent events. Provider and model identifiers, latency, completion reason, and available token usage are normalized before returning to callers.

## Security and privacy

- API keys are accepted only by server-side adapter configuration.
- The key is kept in a private class field and is never included in descriptors, results, or normalized error messages.
- Remote HTTP endpoints are rejected; HTTPS is required. Plain HTTP is allowed only for loopback development endpoints.
- HTTP redirects are rejected so prompts and request bodies are never forwarded to a second endpoint.
- Upstream error bodies are not copied into public exception messages.
- The adapter does not log prompts, completions, authorization headers, or raw upstream payloads.
- Model identifiers may be constrained with a server-configured allowlist.
- Application modules should receive the internal provider interface, not environment configuration or provider credentials.

## Alternatives considered

### Vendor SDK per provider

Rejected for the initial adapter because it introduces provider-specific dependencies and request/response objects into the platform boundary. A later provider can use an SDK internally while preserving the same interface.

### Model gateway as a required dependency

Deferred. A gateway may be useful for routing, fallback, budgets, and centralized observability, but should be selected through a separate ADR and compatibility/security spike.

### Mock adapter only

Rejected as the only implementation because it would not validate HTTP behavior, authorization handling, SSE parsing, timeout behavior, or upstream error normalization.

## Consequences

Positive:

- Domain-facing code remains provider-neutral.
- Unit tests do not require a paid model account or network access.
- An OpenAI-compatible endpoint can be configured without adding a vendor SDK.
- Streaming cancellation and provider failures have stable representations.
- Model identity and available token usage can be recorded for later observability and cost analysis.

Limitations:

- The first version supports text-only chat completion and JSON-object mode.
- Tool calling, images/audio, embeddings, batch APIs, fine-tuning, and provider-specific features are intentionally out of scope.
- OpenAI-compatible services do not all implement identical model listing, token, or streaming semantics. Each additional provider requires adapter-specific compatibility tests.
- Token usage is reported only when the upstream provider returns it; this ADR does not infer cost from token counts.

## Validation evidence

- Deterministic mock tests cover the provider contract and registry.
- Local HTTP server tests cover model listing, authorization header handling, generation, JSON-object mode, SSE streaming, token usage, and normalized HTTP errors.
- CI must pass formatting, architecture checks, strict type checking, unit tests, and build checks before this ADR is accepted.
