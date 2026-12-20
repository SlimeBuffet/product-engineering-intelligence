# ADR-0003: Runtime Contract Validation

- Status: Proposed
- Date: 2026-12-20
- Decision owners: Project maintainers
- Scope: Shared runtime schemas, API payload validation, and inferred TypeScript types

## Context

The system accepts data from browser clients, external repositories, model providers, agent adapters, workflows, and webhooks. TypeScript types alone disappear at runtime and cannot validate data crossing these boundaries.

The API framework should validate requests before domain logic runs and should use the same contract definitions to infer handler types where practical.

## Proposed decision

Adopt **TypeBox with Fastify's TypeBox Type Provider** for the initial TypeScript API contracts.

- Define request and response schemas in the shared contracts package.
- Use JSON Schema-compatible schemas so they can be used for runtime validation, serialization, OpenAPI generation, and non-TypeScript consumers.
- Infer TypeScript types from the runtime schema rather than maintaining separate handwritten types.
- Validate model and agent outputs before they are eligible to create domain commands.
- Keep domain invariants in domain services; transport schema validity is not authorization or business-rule validation.
- Version externally consumed contracts and define compatibility rules before exposing them to third parties.

## Alternatives considered

- **Zod:** excellent TypeScript ergonomics and a Fastify Type Provider exists. It is a viable alternative if a spike shows materially better developer experience or schema support.
- **Plain JSON Schema + json-schema-to-ts:** standards-oriented and avoids an additional schema DSL, but can become verbose for compositional TypeScript-heavy contracts.
- **TypeScript interfaces only:** rejected for request boundaries because they provide no runtime validation.
- **OpenAPI-first code generation:** useful for external API ecosystems but adds a schema generation/round-trip process before the first API surface is stable.

## Evidence

Fastify's current Type Provider documentation explicitly lists TypeBox and documents the `@fastify/type-provider-typebox` integration. It also lists Zod and JSON Schema-to-TypeScript as supported alternatives:
https://fastify.dev/docs/latest/Reference/Type-Providers/

TypeBox is designed to produce JSON Schema while providing TypeScript inference:
https://github.com/sinclairzx81/typebox

## Required validation spike

Before changing status to Accepted, BASE-004 must demonstrate:

1. Request validation rejects malformed and unknown payloads at the API boundary.
2. Response serialization uses the declared response schema.
3. TypeScript types are inferred from schema definitions.
4. Shared schemas can be imported by both API and tests without importing Fastify runtime internals.
5. OpenAPI output (if enabled) preserves required fields, enums, nullable values, and nested references.
6. Model/agent output validation fails closed and cannot bypass domain authorization.

## Consequences

- Runtime schemas become versioned contracts and must be reviewed as API changes.
- Transport validation and domain invariants remain separate layers.
- Zod is not added as a parallel schema system unless an ADR records a concrete need.
