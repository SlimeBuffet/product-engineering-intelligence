# Implementation Backlog

This document is the planning source for the initial Epic and Task set. GitHub Issues are the execution tracker. Keep this file synchronized with issue IDs and status; do not duplicate or silently redefine issue scope.

## ID and priority conventions

- EPIC-XX: domain-level capability.
- BASE-XXX: Phase 0 foundation tasks.
- CONV-XXX, MEM-XXX, DISC-XXX, PRD-XXX, DESIGN-XXX, REPO-XXX, TASK-XXX, ORCH-XXX, AGENT-XXX, EXEC-XXX, QA-XXX, OPS-XXX, GOV-XXX, MODEL-XXX: domain task IDs.
- P0: blocks platform foundation or critical security.
- P1: required for first usable vertical slice.
- P2: later capability or scale enhancement.
- Status values: proposed, ready, in_progress, blocked, in_review, done.

## Epic map

| Epic | Domain | Target phase |
|---|---|---|
| EPIC-00 | Architecture, repository foundation and developer experience | 0 |
| EPIC-01 | Conversation Intelligence | 1 |
| EPIC-02 | Memory & Context Intelligence | 1–2 |
| EPIC-03 | Product Discovery Intelligence | 2 |
| EPIC-04 | Canonical Product Model, PRD & Specifications | 2–3 |
| EPIC-05 | UX/UI & Google Stitch Intelligence | 4 |
| EPIC-06 | Repository & Codebase Intelligence | 5 |
| EPIC-07 | Task & Project Management Intelligence | 6 |
| EPIC-08 | Durable Workflow & Orchestration Intelligence | 7–8 |
| EPIC-09 | Agent Gateway, Protocols & Integrations | 7 |
| EPIC-10 | Sandbox & Execution Intelligence | 8 |
| EPIC-11 | Quality, Evaluation & Verification Intelligence | 9 |
| EPIC-12 | Release & Operations Intelligence | 10 |
| EPIC-13 | Governance, Security & Compliance Intelligence | 0–11 |
| EPIC-14 | Model Provider, Cost & Observability Intelligence | 0–11 |
| EPIC-15 | Web Workspace & Developer Experience | 0–6 |

## GitHub Epic issue index

| Epic | GitHub Issue |
|---|---|
| EPIC-00 | [#1](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/1) |
| EPIC-01 | [#2](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/2) |
| EPIC-02 | [#3](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/3) |
| EPIC-03 | [#4](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/4) |
| EPIC-04 | [#5](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/5) |
| EPIC-05 | [#6](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/6) |
| EPIC-06 | [#7](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/7) |
| EPIC-07 | [#8](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/8) |
| EPIC-08 | [#9](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/9) |
| EPIC-09 | [#10](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/10) |
| EPIC-10 | [#11](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/11) |
| EPIC-11 | [#12](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/12) |
| EPIC-12 | [#13](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/13) |
| EPIC-13 | [#14](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/14) |
| EPIC-14 | [#15](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/15) |
| EPIC-15 | [#16](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/16) |

## Phase 0 GitHub task issue index

| Task | GitHub Issue |
|---|---|
| BASE-001 | [#17](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/17) |
| BASE-002 | [#18](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/18) |
| BASE-003 | [#19](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/19) |
| BASE-004 | [#20](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/20) |
| BASE-005 | [#21](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/21) |
| BASE-006 | [#22](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/22) |
| BASE-007 | [#23](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/23) |
| BASE-008 | [#24](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/24) |
| BASE-009 | [#25](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/25) |
| BASE-010 | [#26](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/26) |
| BASE-011 | [#27](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/27) |
| BASE-012 | [#28](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/28) |
| BASE-013 | [#29](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/29) |
| BASE-014 | [#30](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/30) |
| BASE-015 | [#31](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/31) |
| BASE-018 | [#49](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/49) |

## Phase 0 — executable foundation tasks

### BASE-001 — Define repository engineering standards
Priority: P0. Dependencies: none.
Scope: package conventions, naming, branch/PR rules, commit conventions, code ownership approach, documentation structure.
Acceptance:
- Engineering standards are documented.
- PR checklist and contribution guide exist.
- No runtime-specific agent instruction is treated as authoritative over repository policy.
Deliverables: CONTRIBUTING.md, .editorconfig, branch/PR guidance.

### BASE-002 — Ratify architecture baseline through ADRs
Priority: P0. Dependencies: BASE-001.
Scope: validate web/API/DB/contracts/provider/workflow candidates with small spikes.
Acceptance:
- ADRs record alternatives, tradeoffs, decision, and validation evidence.
- Unvalidated candidates remain Proposed.
- No duplicated workflow orchestrator is selected.
Deliverables: accepted/proposed ADRs and spike reports.

### BASE-003 — Define package boundaries and dependency rules
Priority: P0. Dependencies: BASE-001.
Scope: define apps/packages/services ownership and allowed import directions.
Acceptance:
- Domain boundaries are documented.
- A dependency rule/test prevents forbidden circular imports.
- Shared packages contain contracts/utilities, not arbitrary business logic.
Deliverables: architecture map and package boundary tests.

### BASE-004 — Define runtime contract schemas
Priority: P0. Dependencies: BASE-002, BASE-003.
Scope: establish validated schemas for IDs, errors, pagination, events, artifact refs and timestamps.
Acceptance:
- Runtime schemas and inferred TypeScript types exist.
- Invalid payloads fail closed.
- Schemas are versioned and covered by tests.
Deliverables: packages/contracts initial schemas.

### BASE-005 — Bootstrap TypeScript monorepo and CI
Priority: P0. Dependencies: BASE-001, BASE-002.
Scope: package manager, workspace tooling, lint, format, typecheck, unit test and build pipelines.
Acceptance:
- Fresh clone can install and run all baseline checks.
- CI runs on pull requests.
- Lockfile and Node version are pinned.
Deliverables: workspace config, CI workflow, scripts.

### BASE-006 — Establish Fastify API skeleton
Priority: P0. Dependencies: BASE-004, BASE-005.
Scope: API server, health/readiness, request IDs, error mapping, structured logs, OpenAPI generation.
Acceptance:
- API starts locally and exposes health/readiness.
- Errors follow a stable contract.
- API schema is generated and validated.
Deliverables: apps/api initial service.

### BASE-007 — Establish PostgreSQL and Drizzle persistence
Priority: P0. Dependencies: BASE-002, BASE-005.
Scope: connection lifecycle, ORM configuration, migration tooling, transaction helper.
Acceptance:
- Migrations run on an empty database.
- Migration status can be inspected.
- Integration tests use an isolated database.
Deliverables: packages/database and initial migration.

### BASE-008 — Implement workspace and project identity
Priority: P0. Dependencies: BASE-007, BASE-004.
Scope: workspace, membership, project and repository-link records.
Acceptance:
- A workspace can own multiple projects.
- Every project belongs to one workspace.
- Queries require explicit workspace scope.
- Cross-workspace access tests fail closed.
Deliverables: schema, domain services and API.

### BASE-009 — Implement authentication and authorization baseline
Priority: P0. Dependencies: BASE-006, BASE-008.
Scope: session/token authentication and project/workspace permission checks.
Acceptance:
- Unauthenticated access is rejected.
- Workspace membership is checked on every protected route.
- Tests cover cross-tenant access.
- Secret/session material is never logged.
Deliverables: auth adapter and authorization middleware.

### BASE-010 — Add project event log and transactional outbox
Priority: P0. Dependencies: BASE-007, BASE-008.
Scope: append-only domain events and outbox written in the same transaction as domain changes.
Acceptance:
- Event and domain state commit atomically.
- Outbox consumer is idempotent.
- Retry does not duplicate downstream work.
Deliverables: event/outbox schema, publisher and tests.

### BASE-011 — Establish observability baseline
Priority: P1. Dependencies: BASE-006, BASE-005.
Scope: request correlation IDs, structured logs, metrics and OpenTelemetry traces.
Acceptance:
- API requests have trace/correlation IDs.
- Sensitive fields are redacted.
- Local developer can inspect traces/logs.
Deliverables: observability package and setup guide.

### BASE-012 — Define AI provider adapter contract
Priority: P0. Dependencies: BASE-004, BASE-005.
Scope: provider/model registry, generate/stream interface, structured output, usage metadata and typed errors.
Acceptance:
- Business modules do not import provider-specific SDKs.
- At least one provider adapter passes contract tests.
- Provider/model metadata is captured.
- Secrets are supplied through server-side configuration.
Deliverables: packages/ai-providers and adapter contract tests.

### BASE-013 — Implement structured model output validation
Priority: P0. Dependencies: BASE-004, BASE-012.
Scope: schema-constrained outputs, parse/validation errors, bounded repair attempts.
Acceptance:
- Invalid model output cannot mutate CPM.
- Repair attempts have strict limits.
- Raw model output is stored only under the data-retention policy.
Deliverables: structured-output service and tests.

### BASE-014 — Build initial web workspace shell
Priority: P1. Dependencies: BASE-005.
Scope: Next.js app, workspace/project navigation, responsive shell and empty states.
Acceptance:
- App starts locally.
- Navigation and layout work on desktop/mobile.
- No project data leaks between workspace routes.
Deliverables: apps/web shell.

### BASE-015 — Add documentation and architecture checks to CI
Priority: P1. Dependencies: BASE-005.
Scope: link/markdown checks, ADR conventions, required docs and package ownership.
Acceptance:
- CI detects broken internal links and malformed docs.
- Architecture docs are part of required review.
Deliverables: documentation CI checks.

## Later domain tasks (create after Phase 0 contracts stabilize)

### Conversation
- [CONV-001](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/47): Conversation/thread/message runtime schemas and API input contracts.
- [CONV-002](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/51): Workspace-scoped conversation/message persistence and domain service.
- [CONV-003](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/53): Authenticated HTTP API for conversations and user messages.
- CONV-004: Streaming chat endpoint and cancellation.
- CONV-005: Intent and entity extraction proposal.
- CONV-006: Natural clarification policy and conversation state.
- CONV-007: Attachment ingestion and multimodal metadata.
- CONV-008: Conversation-to-CPM event mapping.

### Memory and context
- MEM-001: Project facts and decision retrieval.
- MEM-002: Conversation summary checkpoints.
- MEM-003: Provenance-aware context retrieval.
- MEM-004: Context pack/token budget generator.
- MEM-005: Conflict, freshness and supersession detection.
- MEM-006: Optional semantic index behind retrieval interface.

### Product discovery
- DISC-001: Product brief schema and compiler.
- DISC-002: Research source and citation capture.
- DISC-003: Prior-art/competitor research connector.
- DISC-004: Persona and problem framing.
- DISC-005: Risk, assumption and open-question register.
- DISC-006: Feature prioritization and MVP scope.

### CPM and PRD
- PRD-001: Requirement and decision domain model.
- PRD-002: Requirement provenance and status transitions.
- PRD-003: Artifact and immutable revision model.
- PRD-004: PRD compiler and templates.
- PRD-005: ADR and API/data contract artifacts.
- PRD-006: Traceability graph and stale-artifact detection.
- PRD-007: Change-impact analysis and selective recompilation.

### UX/UI and Stitch
- DESIGN-001: Sitemap and user journey compiler.
- DESIGN-002: Screen inventory and screen specification.
- DESIGN-003: Design system token model.
- DESIGN-004: Stitch SDK/MCP adapter spike.
- DESIGN-005: Screen prompt compiler.
- DESIGN-006: Design generation run and artifact capture.
- DESIGN-007: Screenshot/HTML visual review and refinement loop.

### Repository intelligence
- REPO-001: Git provider connection and repository snapshot.
- REPO-002: Language/framework/file inventory.
- REPO-003: AST/symbol indexing spike.
- REPO-004: Dependency and API/schema discovery.
- REPO-005: Test/code ownership discovery.
- REPO-006: Relevant-file context pack generation.
- REPO-007: Commit-pinned change-impact analysis.

### Task intelligence
- TASK-001: Epic/task/subtask canonical schema.
- TASK-002: Requirement-to-task traceability.
- TASK-003: Task readiness validator.
- TASK-004: Dependency DAG and cycle detection.
- TASK-005: Critical path and parallelism planner.
- TASK-006: Technical context pack and task compiler.
- TASK-007: GitHub Issues/task export adapter.

### Orchestration and agent gateway
- ORCH-001: Workflow state machine and idempotency contract.
- ORCH-002: Temporal TypeScript proof of concept.
- ORCH-003: Workflow retry/timeout/cancel/checkpoint.
- ORCH-004: Human approval and pause/resume.
- AGENT-001: Agent capability registry.
- AGENT-002: Generic CLI adapter contract.
- AGENT-003: OpenCode adapter.
- AGENT-004: MCP client/server integration.
- AGENT-005: Agent progress and result normalization.
- AGENT-006: Muse adapter after capability verification.
- AGENT-007: A2A/ACP interoperability spike.

### Sandbox and execution
- EXEC-001: Sandbox threat model and runtime comparison.
- EXEC-002: Ephemeral workspace/worktree manager.
- EXEC-003: Resource and network policy enforcement.
- EXEC-004: Scoped secrets injection.
- EXEC-005: Log and artifact/evidence collection.
- EXEC-006: Sandbox cleanup and reproducibility checks.

### Quality and evaluation
- QA-001: Golden dataset and evaluation runner.
- QA-002: Requirement/PRD coverage evaluator.
- QA-003: Promptfoo integration.
- QA-004: Independent task review workflow.
- QA-005: Test evidence and acceptance mapping.
- QA-006: Playwright and visual regression pipeline.
- QA-007: Accessibility and security scan pipeline.
- QA-008: Regression and model/prompt comparison.

### Release and operations
- OPS-001: Environment and release artifact model.
- OPS-002: Release readiness gate.
- OPS-003: Staging deployment adapter.
- OPS-004: Migration and rollback planner.
- OPS-005: Production approval workflow.
- OPS-006: Monitoring and incident ingestion.
- OPS-007: Incident-to-requirement/task feedback.

### Governance and model intelligence
- GOV-001: Permission and policy model.
- GOV-002: Tool allowlist and action risk classification.
- GOV-003: Approval and audit service.
- GOV-004: Secret redaction and vault integration.
- GOV-005: Workspace isolation and security test suite.
- MODEL-001: Provider/model registry.
- MODEL-002: Usage/cost ledger.
- MODEL-003: Routing and fallback policy.
- MODEL-004: Budget/rate limit enforcement.
- MODEL-005: Langfuse/OpenTelemetry integration.

## Dependency principles

- BASE tasks block all domain implementation.
- CPM and artifact model precede downstream PRD/UX/task workflows.
- API/data contracts precede parallel frontend/backend implementation.
- Agent gateway precedes external execution.
- Sandbox threat model and policy enforcement precede untrusted code execution.
- Independent verification precedes task acceptance.
- Release automation follows staging, backup, rollback, and approval controls.

## Task issue convention

Create one GitHub Issue for each Epic and each ready-to-execute task. Epic issues track domain outcomes; task issues represent bounded deliverables. Cross-link issues and keep this backlog synchronized with current issue numbers.


### BASE-018 — Normalize unclassified 4xx API error envelopes
Priority: P1. Dependencies: BASE-004, BASE-006.
Scope: ensure every valid client-error HTTP status maps to a client-error envelope, even when it has no dedicated status-specific code.
Acceptance:
- Existing dedicated HTTP status mappings remain unchanged.
- Other 4xx statuses use the existing VALIDATION_ERROR envelope code and a generic client-safe message.
- Unclassified 5xx statuses remain INTERNAL_ERROR with a generic server-error message.
- Tests prove that details and stack traces are not exposed.
Deliverables: API error mapping, regression tests, and documented behavior.
