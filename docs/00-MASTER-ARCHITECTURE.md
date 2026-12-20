# Master Architecture

## 1. Product definition

Product Engineering Intelligence (PEI) is a conversational, specification-driven platform that turns natural-language product intent into a traceable set of product and engineering artifacts, then coordinates external AI builders through controlled, verifiable workflows.

The platform is not a general-purpose autonomous agent that can act without boundaries. It is an operating system for product formation and software delivery: conversation creates structured intent; deterministic services preserve and validate that intent; AI engines propose analyses and artifacts; workflow orchestration controls execution; policy and human approvals govern consequential actions.

## 2. Product outcomes

- A user can describe a product through ordinary conversation without knowing PRD or UX terminology.
- The system maintains a canonical, versioned product model behind the conversation.
- The system can compile human-readable PRDs, architecture specs, UX flows, design systems, and Google Stitch prompts from that model.
- The system can inspect an existing repository and use its actual architecture as implementation context.
- The system can derive epics and executable tasks, with traceability, dependencies, acceptance criteria, and test plans.
- Work can be handed to multiple AI builders using adapters and standard contracts.
- Task execution is isolated, durable, observable, and evidence-based.
- Release feedback can be translated into new product requirements and tasks.

## 3. System planes

### Experience plane
- Web workspace and chat.
- Project dashboard and artifact browser.
- Requirement/decision review.
- UX/design review and Stitch handoff.
- Task board, execution timeline, and approval inbox.

### Intelligence plane
- Conversation and intent understanding.
- Product discovery and requirement extraction.
- Canonical Product Model services.
- PRD and specification compilation.
- UX, design-system, and prompt compilation.
- Repository/codebase analysis.
- Task decomposition and dependency planning.
- Quality evaluation and change impact analysis.

### Control plane
- Identity, workspace isolation, and permissions.
- Agent/provider/tool registry.
- Workflow state and durable execution.
- Policy evaluation and human approval.
- Budget/rate limits and secret access.
- Audit log, tracing, and operations.

### Execution plane
- AI provider calls.
- Stitch SDK/MCP integrations.
- External agent adapters.
- Repository worktrees and isolated sandboxes.
- CI/test execution.
- Deployment adapters (later phase).

## 4. High-level architecture

```text
Web Workspace
  └─ API Gateway / BFF
      ├─ Conversation Service
      ├─ Project & Artifact API
      ├─ Canonical Product Model
      ├─ Intelligence Modules
      │   ├─ Discovery / Requirements / PRD
      │   ├─ UX / Design / Stitch
      │   ├─ Repository Intelligence
      │   ├─ Task Planning
      │   └─ Quality / Change Impact
      ├─ Policy & Approval Service
      ├─ Provider & Agent Gateway
      └─ Workflow Control
          ├─ Durable Workflow Engine
          ├─ AI / Integration Workers
          ├─ Agent Execution Workers
          └─ Evaluation Workers

PostgreSQL = transactional source of truth
Object Storage = binary / large artifacts
Redis = cache and ephemeral coordination only
Git Provider = source-control and PR evidence
Observability = traces, metrics, logs, evaluation records
```

## 5. Architecture style

Start with a **modular monolith** for domain services and a small number of separately deployed workers. Extract services only when there is a measurable operational, scaling, security, or ownership reason.

Do not make every intelligence module a microservice. Modules must have explicit boundaries and contracts even when they share a deployment.

Use event-driven integration for durable domain changes, but keep synchronous API requests for user-facing reads and commands.

## 6. Canonical flow

1. User sends a natural-language message.
2. Conversation service loads the relevant project context.
3. AI produces a candidate interpretation and structured change proposal.
4. Validators check schema, provenance, and conflicts.
5. The domain layer applies accepted changes to the Canonical Product Model.
6. An event is recorded transactionally through an outbox.
7. Impact analysis identifies artifacts that need recompilation.
8. Artifact compilers update affected PRD/UX/design/task projections.
9. Workflow engine schedules eligible long-running work.
10. Agent gateway dispatches bounded tasks.
11. Execution results and evidence are verified.
12. Accepted results update project state and may create follow-up work.

## 7. Deterministic versus probabilistic responsibilities

Use deterministic code for:
- Identity, authorization, tenancy, and policy enforcement.
- Schema validation and state transitions.
- Versioning, IDs, provenance, audit, and dependency calculations.
- Task eligibility, retries, idempotency, and workflow state.
- Budget enforcement and approval gates.
- Test execution and evidence capture.

Use models for:
- Natural-language understanding.
- Discovery synthesis and requirement suggestions.
- PRD/UX/design drafting.
- Repository explanation and code-context synthesis.
- Task decomposition proposals.
- Visual and semantic review.
- Failure diagnosis and remediation proposals.

A model may propose state changes; the domain layer validates and applies them.

## 8. Recommended technical baseline

These are initial candidates, not immutable choices. Each must be confirmed with an ADR and a small compatibility spike before production adoption.

| Area | Initial candidate | Boundary |
|---|---|---|
| Web | Next.js + TypeScript | Chat and project workspace |
| API | Fastify + TypeScript | Modular HTTP API |
| Contracts | Zod or TypeBox; OpenAPI | Runtime and public contracts |
| Database | PostgreSQL | Canonical transactional state |
| ORM | Drizzle | Typed persistence |
| Search | PostgreSQL full-text; pgvector when justified | Retrieval, not source of truth |
| Workflow | Temporal | Durable long-running workflows |
| Cache | Redis | Cache/ephemeral coordination |
| Storage | S3-compatible object storage | Screenshots, exports, attachments |
| AI interaction | Vercel AI SDK or provider adapter | Streaming and model calls |
| Agent protocols | MCP, A2A, native adapters | Interoperability |
| Code analysis | Tree-sitter, SCIP, AST tooling | Repository intelligence |
| Sandbox | OpenSandbox / container or microVM runtime | Isolated execution |
| Evaluation | Promptfoo, custom tests, Langfuse | Quality and observability |
| Telemetry | OpenTelemetry | Traces, metrics, logs |
| Testing | Vitest + Playwright | Automated verification |

## 9. Critical invariants

- CPM is the single source of truth for accepted product knowledge.
- Markdown and JSON artifacts are generated projections with provenance and version references.
- Every accepted requirement has a stable ID and source.
- Every task traces to at least one requirement, architecture decision, or explicitly approved maintenance objective.
- No task can be marked complete solely by an agent's self-report.
- Implementation and independent verification are separate responsibilities for consequential tasks.
- Workflows are idempotent and resumable.
- External calls are recorded with provider, model, input/output references, cost where available, and correlation IDs.
- Tool execution is restricted by policy, scope, environment, and approval level.
- Secrets are never included in prompts, task bundles, logs, or generated artifacts.

## 10. Key architectural decisions to record

Create ADRs before committing to:
1. API and frontend runtime.
2. CPM persistence and revision strategy.
3. Workflow engine and job boundaries.
4. AI provider abstraction.
5. Memory/retrieval strategy.
6. Agent adapter contract.
7. Sandbox runtime and threat model.
8. Artifact storage and content-addressing.
9. Multi-tenant authorization model.
10. Evaluation and telemetry retention.

## 11. Non-goals for initial release

- Building a new foundation model.
- Reimplementing Google Stitch.
- Replacing GitHub as the source-control provider.
- Unrestricted autonomous production deployment.
- A microservice per intelligence domain.
- Adopting every repository in the research catalog.
- Treating vector search as project memory's authoritative store.
