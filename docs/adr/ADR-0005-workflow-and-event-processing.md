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

## Consequences

- The project event log and outbox are durable domain infrastructure.
- Outbox consumers must be idempotent and observable.
- Phase 0–1 remain deployable without Redis or Temporal.
- Temporal adoption requires a new ADR with a workflow-resume test, upgrade/versioning plan, and operational cost analysis.
