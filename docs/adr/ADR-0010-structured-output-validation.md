# ADR-0010: Structured model output validation

- Status: Proposed pending CI and maintainer review
- Date: 2026-12-21
- Decision owners: Project maintainers
- Scope: provider-neutral parsing and schema validation of model-generated structured data
- Related task: BASE-013

## Context

Model output is untrusted input. Even when a provider supports JSON response mode or schema-constrained generation, the returned bytes may be malformed, incomplete, oversized, or semantically invalid for the application's current contract. Invalid output must never be applied directly to canonical product data.

BASE-012 introduces provider-neutral generation results and typed errors. BASE-013 adds a reusable validation boundary without coupling domain services to a provider SDK.

## Decision

Use the `generateStructuredOutput` helper in `@pei/ai-providers` to parse JSON and validate it against a caller-supplied TypeBox schema.

- Require an explicit schema version and return that version beside the validated value.
- Enforce an output-size limit before parsing and a bounded generation/repair attempt count (one to three attempts).
- Supply the previous response and machine-readable validation issues to the caller's next-attempt callback. Prompt repair policy stays with the caller; transport/provider failures are propagated and are not retried as schema failures.
- Reject malformed JSON and schema violations. Do not coerce values, strip Markdown fences, remove unknown properties, or silently change meaning.
- Return provider/model/request metadata for every attempt but do not include raw model text in successful results or validation errors.
- Raw text is transient input to the generation callback. The helper does not log or persist it. Any separate retention must be explicit, access-controlled, redacted, and governed by a data-retention policy.
- Only domain services may apply a validated result to the canonical product model. The helper itself has no database or mutation dependency.

## Alternatives considered

1. Trust provider JSON mode alone. Rejected because provider response formats do not replace application-side validation.
2. Coerce or clean invalid values to fit the schema. Rejected because silent transformation can change user intent and conceal model errors.
3. Put parsing and repair logic in each domain service. Rejected because it duplicates security-sensitive behavior and produces inconsistent retry/retention rules.
4. Allow unbounded repair loops. Rejected because they create cost, latency, and runaway execution risk.

## Consequences

- Domain services receive typed, version-labelled values only after validation.
- Invalid outputs produce stable machine-readable issue paths and bounded repair opportunities.
- The callback can inspect the preceding raw response in memory to formulate a repair request; callers must not log or persist it by default.
- Provider failures remain distinguishable from schema failures and are not hidden by automatic retries.
- This helper does not prove semantic correctness. Consequential changes still require domain invariants, authorization, and appropriate human approval.

## Evidence and validation

- Unit tests cover valid output, malformed JSON, missing fields, invalid enums, scalar type mismatch, oversized responses, bounded repair attempts, cancellation, and provider-error propagation.
- CI must pass on the exact PR head before this ADR is considered for acceptance.
