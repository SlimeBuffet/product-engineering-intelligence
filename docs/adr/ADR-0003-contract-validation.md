# ADR-0003: Runtime Contract Validation

- Status: Accepted for the initial platform baseline
- Date: 2026-12-20
- Decision owners: Project maintainers
- Scope: Shared runtime schemas, API payload validation, and inferred TypeScript types

## Context

The system accepts data from browser clients, external repositories, model providers, agent adapters, workflows, and webhooks. TypeScript types alone disappear at runtime and cannot validate data crossing these boundaries.

## Decision

Adopt **TypeBox 1.x** for shared TypeScript runtime contracts.

- Define request and response schemas in the shared contracts package.
- Use JSON Schema-compatible schemas for runtime validation, serialization, OpenAPI generation, and non-TypeScript consumers.
- Infer TypeScript types from runtime schema definitions rather than maintaining duplicate handwritten definitions.
- Validate model and agent outputs before they can create domain commands.
- Keep domain invariants in domain services; schema validity is not authorization or business-rule validation.
- Version externally consumed contracts and define compatibility rules before third-party exposure.
- Pin TypeBox in the workspace manifest and lockfile.

## Alternatives considered

- **Zod:** strong TypeScript ergonomics and a Fastify type provider, but adding a second schema system is not justified by current requirements.
- **Plain JSON Schema + json-schema-to-ts:** standards-oriented, but more verbose for TypeScript-heavy compositional contracts.
- **TypeScript interfaces only:** rejected at request and integration boundaries because they provide no runtime validation.
- **OpenAPI-first code generation:** deferred until external API consumers require a generated client-first workflow.

## Implementation evidence

- `packages/contracts` provides versioned schemas for IDs, timestamps, API errors, pagination, workspace/project references, domain events, outbox envelopes, artifact references, task lifecycle values, and normalized agent results.
- `parseContract` performs fail-closed runtime validation and rejects unrecognized properties for the declared contracts.
- The Fastify API uses the TypeBox type provider and TypeBox response schemas for operational routes.
- `@fastify/swagger` generates the OpenAPI document at `GET /openapi.json`.
- Contract tests cover valid, invalid, and boundary payloads; API tests cover route responses and error behavior.

## Validation

- Clean npm install using the committed lockfile: passed in GitHub Actions.
- Strict TypeScript checks: passed.
- Formatting and architecture boundary checks: passed.
- Contract and API unit tests: passed.
- Package builds: passed.

The initial contract baseline is accepted. Request DTOs for product endpoints, OpenAPI client generation, and compatibility/migration checks remain future work and must be introduced with the relevant API/domain modules.

## Consequences

- Runtime schemas are versioned contracts and changes are reviewed as API compatibility changes.
- Transport validation and domain invariants remain separate layers.
- Provider SDK objects, secrets, raw prompts, and unredacted tool output do not belong in shared contracts.
- Zod is not added as a parallel schema system without a new ADR documenting a concrete need.
