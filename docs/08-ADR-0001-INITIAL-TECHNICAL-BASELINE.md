# ADR-0001: Initial Technical Baseline

- Status: Proposed
- Date: 2026-12-20
- Decision owners: Project maintainers
- Scope: Initial platform implementation

## Context

The platform requires a conversational web workspace, TypeScript APIs, persistent structured project state, AI provider integration, long-running workflows, repository analysis, and external agent adapters. The initial implementation must remain practical to develop and operate while leaving room for independently scalable workers.

## Decision proposal

- TypeScript as the primary application language.
- Next.js for the web workspace.
- Fastify for the modular API.
- PostgreSQL as the canonical transactional database.
- Drizzle as the initial ORM/query layer.
- Zod or TypeBox for runtime contract validation (select one during Phase 0).
- Vercel AI SDK or a small internal provider adapter for model interaction (confirm via spike).
- Temporal TypeScript SDK for durable workflows after the initial domain flow is proven.
- Redis only for cache/ephemeral coordination where measured need exists.
- S3-compatible object storage for binary/large artifacts.
- OpenTelemetry for instrumentation.
- Langfuse as an optional AI trace/evaluation backend.

## Alternatives considered

- NestJS instead of Fastify: stronger batteries-included application conventions, but adds framework structure that should be justified by team needs.
- Hono: lightweight alternative, especially for edge-oriented services.
- Prisma instead of Drizzle: mature ORM and migration workflow; compare generated types and query needs.
- BullMQ/Trigger.dev/Hatchet instead of Temporal: potentially simpler for background jobs; compare retry, replay, operational complexity, and durable workflow needs.
- LangGraphJS/Mastra as the primary orchestrator: useful for agent reasoning and TypeScript workflow composition, but do not overlap with the durable business workflow engine without a clear boundary.
- Microservices from day one: rejected due to operational overhead and early coupling risk.

## Consequences

- The domain model and contracts must remain independent of framework-specific types.
- Temporal adoption requires an operational deployment and workflow versioning plan.
- The system should start as a modular monolith with separate worker processes only when necessary.
- Redis is not the authoritative job or project-state store.
- Provider and agent integrations must be hidden behind internal interfaces.

## Required validation spikes

1. Fastify + Drizzle + PostgreSQL migration/transaction proof.
2. Next.js chat streaming with the selected provider adapter.
3. Temporal workflow resume/retry and TypeScript versioning proof.
4. MCP client/server and agent adapter proof.
5. Object storage upload, signed URL, and artifact hash proof.

## Acceptance

This ADR becomes Accepted only after Phase 0 spikes are documented with benchmark/operational results. Until then, this is a proposed baseline, not a locked production decision.
