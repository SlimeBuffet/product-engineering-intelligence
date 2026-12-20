# Implementation Roadmap

## Delivery strategy

Build the platform in vertical slices. The architecture targets the full lifecycle, but initial releases must prove the canonical data model, conversation flow, artifact compilation, and task handoff before adding autonomous execution.

### Phase 0 — Repository and engineering foundation
- Repository conventions, ADR process, CI, lint, formatting, typecheck, tests.
- Architecture boundaries and package contracts.
- PostgreSQL connection, migrations, transaction conventions.
- Workspace/project identity and authorization baseline.
- Event log and transactional outbox.
- API error and response conventions.
- Provider configuration and secret handling.
Exit gate: empty service can start, migrate, test, and run CI with documented local setup.

### Phase 1 — Conversational project workspace
- Web chat workspace.
- Project/conversation/message persistence.
- Streaming responses.
- Provider adapter and model registry.
- Structured model output with runtime validation.
- Context retrieval and project summaries.
Exit gate: user can chat, resume a project, and inspect durable message history.

### Phase 2 — Canonical Product Model and discovery
- Facts, requirements, decisions, assumptions, risks.
- Provenance and status transitions.
- Product brief and discovery artifacts.
- Research source capture and citation tracking.
- Conflict and clarification workflow.
Exit gate: conversation can create proposed changes; accepted changes are auditable and versioned.

### Phase 3 — PRD and specification compilation
- PRD generator and templates.
- Functional/non-functional requirements.
- User stories, business rules, acceptance criteria.
- ADR, API contracts, data contracts.
- Artifact revisions and source traceability.
Exit gate: PRD is compiled from CPM and can be reproduced from pinned source revisions.

### Phase 4 — UX/UI and Stitch
- UX architecture, sitemap and user journeys.
- Screen inventory and screen specifications.
- Design system artifact.
- Google Stitch Skills/SDK integration.
- Prompt compiler, generation tracking, screenshot/HTML capture.
- Design review and refinement.
Exit gate: selected requirements can be represented as screens and generated design prompts.

### Phase 5 — Repository intelligence
- GitHub repository connection and safe clone/fetch.
- Language/framework and structure inventory.
- AST/symbol index.
- API/schema/test discovery.
- Context pack and change impact.
Exit gate: task planner can reference exact commit and relevant source paths.

### Phase 6 — Task intelligence
- Epic/task/subtask model.
- Dependency DAG and cycle detection.
- Task readiness validator.
- Acceptance criteria and test-plan compiler.
- Adapter-specific task renderers.
- Backlog UI and exports.
Exit gate: accepted requirements can generate verifiable, dependency-aware builder tasks.

### Phase 7 — Agent gateway and handoff
- Agent registry and capability declarations.
- OpenCode and generic CLI adapter first.
- MCP adapter and integration tests.
- Submit/status/cancel/result contract.
- Execution report and evidence ingestion.
Exit gate: one task can be assigned to an external agent and result returned with traceable evidence.

### Phase 8 — Durable orchestration and isolated execution
- Temporal workflow integration.
- Idempotency, retries, timeout and cancellation.
- Sandbox runner evaluation and deployment.
- Git worktree/branch lifecycle.
- Resource and network constraints.
Exit gate: failed workflow resumes safely; multiple independent tasks execute in isolated workspaces.

### Phase 9 — Quality intelligence
- Independent review pipeline.
- Test execution and evidence mapping.
- Prompt/LLM evaluations.
- Visual and accessibility checks.
- Security/dependency scanning.
- Rework loops with retry limits.
Exit gate: tasks can only be accepted with criterion-linked verification evidence.

### Phase 10 — Release and operations
- Release readiness checks.
- Staging environments.
- Migration and rollback plans.
- Approval gates and deployment adapters.
- Logs, metrics, traces, incident-to-task feedback.
Exit gate: a verified release candidate can be staged and rolled back under policy.

### Phase 11 — Governance and optimization
- Advanced RBAC/ABAC and policy engine.
- Budget/rate limit enforcement.
- Model routing and failover.
- Workspace administration and audit exports.
- Cost/performance analytics.
- Golden datasets and regression evaluation.
Exit gate: platform operation is measurable, governed, and reproducible.

## Cross-phase engineering requirements

- Unit, contract, and integration tests grow with every phase.
- OpenAPI/JSON schemas and generated types remain versioned.
- Database migrations are reversible where feasible and tested against representative data.
- Security threat model is reviewed before enabling repository code execution.
- Observability and audit events are added before external agent execution.
- Each phase closes with ADR updates, docs, and acceptance evidence.

## Release strategy

- Internal alpha: Phases 0–3.
- Design beta: Phase 4.
- Builder-task beta: Phases 5–7.
- Controlled autonomous beta: Phases 8–9.
- Production release: Phases 10–11 after security and recovery gates.

Do not treat phase names as deadlines. Advance only when exit criteria pass.
