# ADR-0005: Workflow and Event Processing Boundary

- Status: Accepted for Phase 0–1; durable workflow engine deferred
- Date: 2026-12-20
- Decision owners: Project maintainers
- Scope: Domain events, asynchronous processing, retries, and future multi-step agent workflows

## Context

The product will eventually run multi-step workflows involving model calls, repository analysis, agent execution, approvals, QA, and release operations. These operations may last minutes or hours and must survive process restarts. The initial project and conversation flows, however, do not yet require a heavyweight workflow engine.

## Decision

For Phase 0–1:

- Persist domain state and its corresponding outbox event in one PostgreSQL transaction.
- Process outbox records with an idempotent worker/consumer contract.
- Record event ID, aggregate ID, event type, schema version, creation time, attempt count, and processing state.
- Use bounded retries with exponential backoff and a dead-letter/quarantine state after the retry policy is exhausted.
- Make commands idempotent where clients or providers may retry.
- Keep event payloads small; reference canonical IDs and revisions instead of copying large mutable documents.
- Do not use Redis queues as the authoritative workflow or project state.

For later durable workflows:

- Evaluate **Temporal TypeScript SDK** when Phase 7–8 introduces long-running agent execution, human approvals, pause/resume, and durable checkpoints.
- If Temporal is adopted, it owns durable business workflow execution and retry state.
- LangGraphJS, Mastra, or similar libraries may be evaluated only for bounded model-reasoning subgraphs, not as a second durable business workflow engine.
- External agents remain execution providers behind the agent gateway; they do not own project workflow state.

## Alternatives considered

- **Temporal immediately:** capable and durable, but introduces operational deployment, workflow versioning, and upgrade complexity before the first workflow requires it.
- **BullMQ/Redis:** simpler job queue model for many background tasks, but does not by itself define durable multi-step business workflow semantics or human approval state.
- **Trigger.dev/Hatchet:** viable alternatives for background execution; compare recovery semantics and operational burden when Phase 7–8 is reached.
- **LangGraphJS/Mastra as the only orchestrator:** useful for agent reasoning but not selected as canonical business workflow state.
- **One orchestrator per agent/provider:** rejected because it fragments retry, audit, approval, and cancellation semantics.

## Evidence and validation

- The design uses PostgreSQL as the canonical state store (ADR-0004) so the domain mutation and corresponding outbox record can be committed atomically in one database transaction.
- BASE-010 (#26) is the implementation and verification gate for transactional outbox behavior. Its required evidence includes transaction atomicity, safe handling of publisher failure, idempotent duplicate delivery, and bounded retry behavior; these outcomes must not be treated as validated until the task's CI checks pass.
- Temporal has not been adopted. Before a Phase 7–8 adoption, a separate decision must include workflow-resume/retry tests, workflow-versioning and upgrade planning, and operational cost analysis.

## Implementation evidence — BASE-010

- Project mutations persist the versioned domain event and its outbox envelope in the same PostgreSQL transaction.
- The event log is workspace-scoped and append-only; database constraints and triggers prevent mutation of committed event history.
- The relay claims pending or expired-lease messages with `FOR UPDATE SKIP LOCKED`, fences acknowledgement and retry updates with claim tokens, and applies bounded exponential backoff before dead-lettering.
- Delivery is explicitly at-least-once. Consumers use the stable message ID as an idempotency key; database-only consumer effects and processed-message markers commit atomically.
- CI run [#333](https://github.com/SlimeBuffet/product-engineering-intelligence/actions/runs/50845055135) passed on exact implementation head `b034c4a60c27a6eba5c0cb2e9671383eef2ce2c4`: 58/58 unit tests and 15/15 PostgreSQL integration tests. Formatting, documentation/link checks, package ownership, API/contract documentation impact, architecture, TypeScript, migration journal/application/status, and package build also passed. Coverage includes database rejection of inconsistent outbox lease/publication state metadata.

## Consequences

- The project event log and outbox are durable domain infrastructure.
- Outbox consumers must be idempotent and observable.
- Phase 0–1 remain deployable without Redis or Temporal.
- Temporal adoption requires a new ADR with a workflow-resume test, upgrade/versioning plan, and operational cost analysis.
