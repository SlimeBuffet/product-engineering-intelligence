# ADR-0001: Initial Technical Baseline

- Status: Proposed
- Date: 2026-12-20
- Decision owners: Project maintainers
- Scope: Initial platform implementation

> This document is the initial baseline proposal. More specific decisions are recorded in [the ADR index](adr/README.md). Where a newer ADR narrows or defers a choice, the newer ADR is authoritative.

## Context

The platform requires a conversational web workspace, TypeScript APIs, persistent structured project state, AI provider integration, long-running workflows, repository analysis, and external agent adapters. The initial implementation must remain practical to develop and operate while leaving room for independently scalable workers.

## Decision proposal

- TypeScript as the primary application language.
- Next.js for the web workspace.
- Fastify for the modular API.
- PostgreSQL as the canonical transactional database.
- Drizzle as the preferred ORM candidate, pending an executable migration/transaction spike.
- TypeBox as the preferred runtime contract candidate, pending BASE-004 validation.
- A small internal provider adapter as the default boundary; Vercel AI SDK remains a candidate pending streaming/cancellation tests.
- Temporal TypeScript SDK for durable workflows only after long-running agent flows are introduced and validated.
- Redis only for cache/ephemeral coordination where measured need exists.
- S3-compatible object storage for binary/large artifacts, pending upload/hash/signed-URL spike.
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

1. Fastify API startup, schema validation, and graceful-shutdown proof.
2. Next.js production build and streaming UI proof.
3. PostgreSQL migration/transaction/tenant-scope proof with the selected stable driver/ORM.
4. Model provider streaming, cancellation, usage metadata, and typed-error proof.
5. Temporal workflow resume/retry and TypeScript versioning proof before adopting it.
6. MCP client/server and agent adapter contract proof.
7. Object storage upload, signed URL, and artifact hash proof.

## Acceptance

The granular ADRs under `docs/adr/` record accepted platform choices and candidates that remain Proposed. This overview remains Proposed until the remaining implementation spikes produce evidence. Do not describe a Proposed candidate as an implemented or production-validated dependency.
