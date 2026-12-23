# Intelligence Domain Catalog

This document defines the responsibility, input, output, and initial repository references for each intelligence domain. Repository links are research candidates, not approved dependencies.

## 01. Conversation Intelligence

**Purpose:** Make ordinary-language conversation the primary interface.

Responsibilities:
- Conversation/thread lifecycle and message persistence.
- Intent and entity recognition.
- Clarification strategy that asks only the most useful question.
- Streaming responses and tool events.
- Attachments and multimodal inputs.
- User-facing explanation of changes applied to the project.

Inputs: user message, conversation state, relevant CPM context, permissions.
Outputs: response stream, structured interpretation proposal, tool/workflow proposals.

References:
- https://github.com/vercel/ai
- https://github.com/assistant-ui/assistant-ui
- https://github.com/danny-avila/LibreChat
- https://github.com/lobehub/lobehub
- https://github.com/open-webui/open-webui

## 02. Memory & Context Intelligence

**Purpose:** Retrieve the right context without sending all history to every model call.

Responsibilities:
- Conversation summaries.
- Project facts and decisions.
- User preferences separated from project facts.
- Retrieval with source and timestamp.
- Conflict and supersession handling.
- Context pack generation and token budgeting.

Inputs: query, project ID, artifact graph, ACL scope.
Outputs: ranked context pack with source IDs, provenance, and freshness.

References:
- https://github.com/getzep/graphiti
- https://github.com/mem0ai/mem0
- https://github.com/topoteretes/cognee
- https://github.com/pgvector/pgvector
- https://github.com/qdrant/qdrant

Rule: relational CPM records remain authoritative; semantic/vector memory is an index and retrieval aid.

## 03. Product Discovery Intelligence

**Purpose:** Discover the problem and product opportunity before committing to a solution.

Responsibilities:
- Problem framing and target-user discovery.
- Market/competitor research with citations and dates.
- Existing-solution and prior-art research.
- Product goals, constraints, risks, and assumptions.
- Feature prioritization and MVP scope.
- Product brief and discovery report.

References:
- https://github.com/bmad-code-org/BMAD-METHOD
- https://github.com/langchain-ai/open_deep_research
- https://github.com/firecrawl/firecrawl
- https://github.com/browser-use/browser-use
- https://github.com/PostHog/posthog
- https://github.com/formbricks/formbricks

## 04. PRD & Specification Intelligence

**Purpose:** Convert conversation and discovery into structured, reviewable product specifications.

Responsibilities:
- Functional and non-functional requirements.
- User stories and business rules.
- Acceptance criteria.
- Constraints, risks, open questions, and decisions.
- Architecture decision records and API/data contracts.
- Requirements traceability and PRD projections.

References:
- https://github.com/github/spec-kit
- https://github.com/Fission-AI/OpenSpec
- https://github.com/bmad-code-org/BMAD-METHOD
- https://github.com/obra/superpowers
- https://github.com/eyaltoledano/claude-task-master
- https://github.com/adr/madr
- https://github.com/structurizr/dsl

## 05. UX/UI & Design Intelligence

**Purpose:** Turn validated product requirements into coherent UX, visual system, and screen-specific design instructions.

Responsibilities:
- Personas and user journeys.
- Information architecture and sitemap.
- Screen inventory and screen specifications.
- Interaction states, accessibility, and responsive behavior.
- Design tokens and component rules.
- Stitch prompt compilation and visual review.

References:
- https://github.com/google-labs-code/stitch-skills
- https://github.com/google-labs-code/stitch-sdk
- https://github.com/nextlevelbuilder/ui-ux-pro-max-skill
- https://github.com/anthropics/skills
- https://github.com/pbakaus/impeccable
- https://github.com/shadcn-ui/ui
- https://github.com/radix-ui/primitives
- https://github.com/storybookjs/storybook
- https://github.com/figma/mcp-server-guide

Important: Google Stitch is an external design-generation system. Use its supported SDK/MCP/API surfaces; do not claim access to proprietary model internals.

## 06. Repository & Codebase Intelligence

**Purpose:** Understand an existing codebase before planning changes or dispatching builders.

Responsibilities:
- Repository inventory and language/framework detection.
- AST and symbol indexing.
- Dependency, import, and call relationship analysis.
- API/schema/test discovery.
- Architecture mapping and coding-convention extraction.
- Git history and ownership context.
- Relevant-file/context-pack generation.
- Change-impact analysis.

References:
- https://github.com/tree-sitter/tree-sitter
- https://github.com/ast-grep/ast-grep
- https://github.com/scip-code/scip
- https://github.com/yamadashy/repomix
- https://github.com/oraios/serena
- https://github.com/sourcegraph/zoekt
- https://github.com/Aider-AI/aider
- https://github.com/continuedev/continue

## 07. Task & Project Management Intelligence

**Purpose:** Turn approved requirements and technical plans into executable, dependency-aware work.

Responsibilities:
- Epic/story/task decomposition.
- Task sizing and scope boundaries.
- Dependency DAG and cycle detection.
- Critical path and parallelism analysis.
- Technical contract and context pack.
- Acceptance criteria and test plans.
- Backlog prioritization and replanning.

References:
- https://github.com/eyaltoledano/claude-task-master
- https://github.com/github/spec-kit
- https://github.com/bmad-code-org/BMAD-METHOD
- https://github.com/obra/superpowers
- https://github.com/makeplane/plane
- https://github.com/Leantime/leantime
- https://github.com/go-vikunja/vikunja

## 08. Agent Orchestration Intelligence

**Purpose:** Coordinate durable, bounded workflows and specialist execution.

Responsibilities:
- Workflow state machines.
- Durable execution, checkpointing, retries, timeout, cancellation.
- Human approval and pause/resume.
- Agent routing and concurrency limits.
- Idempotency and compensation.
- Workflow event history.

References:
- https://github.com/temporalio/sdk-typescript
- https://github.com/langchain-ai/langgraphjs
- https://github.com/mastra-ai/mastra
- https://github.com/openai/openai-agents-js
- https://github.com/crewAIInc/crewAI
- https://github.com/triggerdotdev/trigger.dev
- https://github.com/hatchet-dev/hatchet

Initial decision candidate: Temporal owns durable business workflow lifecycle. Use a graph/agent framework only for bounded reasoning subflows where its value is demonstrated.

## 09. Agent Protocol & Integration Intelligence

**Purpose:** Connect multiple builders without making any one runtime mandatory.

Responsibilities:
- Agent capability registry.
- Native adapters for CLI, API, MCP, and A2A.
- Task submission and result normalization.
- Progress, cancellation, health, and artifact collection.
- Identity, authorization, and rate limits.

References:
- https://github.com/modelcontextprotocol/typescript-sdk
- https://github.com/modelcontextprotocol/inspector
- https://github.com/a2aproject/A2A
- https://github.com/agentclientprotocol/agent-client-protocol
- https://github.com/ag-ui-protocol/ag-ui
- https://github.com/OpenHands/software-agent-sdk
- https://github.com/anomalyco/opencode
- https://github.com/github/github-mcp-server

## 10. Sandbox & Execution Intelligence

**Purpose:** Give coding agents isolated workspaces and bounded tools.

Responsibilities:
- Workspace and worktree provisioning.
- Container/microVM lifecycle.
- CPU, memory, time, disk, and network limits.
- Secret injection with least privilege.
- Artifact and log capture.
- Cleanup and reproducibility.

References:
- https://github.com/opensandbox-group/OpenSandbox
- https://github.com/e2b-dev/infra
- https://github.com/firecracker-microvm/firecracker
- https://github.com/google/gvisor
- https://github.com/kata-containers/kata-containers
- https://github.com/moby/moby

Security review is mandatory before executing untrusted agent-generated code.

## 11. Quality Assurance & Evaluation Intelligence

**Purpose:** Verify AI outputs and software outcomes independently.

Responsibilities:
- LLM prompt/model evaluation.
- Requirement coverage and traceability checks.
- PRD and task consistency checks.
- Unit, integration, contract, end-to-end, accessibility, visual tests.
- Security/dependency scans.
- Independent code review and evidence collection.
- Regression evaluation and golden datasets.

References:
- https://github.com/promptfoo/promptfoo
- https://github.com/confident-ai/deepeval
- https://github.com/Arize-ai/phoenix
- https://github.com/langfuse/langfuse
- https://github.com/microsoft/playwright
- https://github.com/vitest-dev/vitest
- https://github.com/dequelabs/axe-core
- https://github.com/semgrep/semgrep
- https://github.com/aquasecurity/trivy
- https://github.com/anchore/grype

## 12. Release & Operations Intelligence

**Purpose:** Manage verified release preparation and operational feedback.

Responsibilities:
- CI/CD and deployment plans.
- Environment and configuration management.
- Release notes and migration checks.
- Feature flags and progressive rollout.
- Monitoring, incidents, rollback and feedback-to-task loops.

References:
- https://github.com/argoproj/argo-cd
- https://github.com/fluxcd/flux2
- https://github.com/dagger/dagger
- https://github.com/Unleash/unleash
- https://github.com/PostHog/posthog
- https://github.com/grafana/grafana
- https://github.com/prometheus/prometheus
- https://github.com/open-telemetry/opentelemetry-collector
- https://github.com/getsentry/sentry

## 13. Governance & Security Intelligence

**Purpose:** Enforce platform, project, user, agent, and tool boundaries.

Responsibilities:
- Authentication and workspace isolation.
- RBAC/ABAC and resource-level authorization.
- Tool and action policies.
- Human approval rules.
- Secret lifecycle and access control.
- Audit, data retention, and privacy.
- Risk scoring and security events.

References:
- https://github.com/open-policy-agent/opa
- https://github.com/openfga/openfga
- https://github.com/casbin/casbin
- https://github.com/cerbos/cerbos
- https://github.com/keycloak/keycloak
- https://github.com/goauthentik/authentik
- https://github.com/Infisical/infisical
- https://github.com/hashicorp/vault

## 14. Model Provider & Cost Intelligence

**Purpose:** Route model calls by task, quality, availability, privacy, and budget.

Responsibilities:
- Provider adapters and model registry.
- Capability and modality metadata.
- Routing and fallback.
- Token/cost tracking.
- Rate limits and budgets.
- Latency, quality, and failure telemetry.
- Local model support when appropriate.

References:
- https://github.com/BerriAI/litellm
- https://github.com/Portkey-AI/gateway
- https://github.com/Helicone/helicone
- https://github.com/langfuse/langfuse
- https://github.com/ollama/ollama
- https://github.com/ggml-org/llama.cpp
- https://github.com/vllm-project/vllm
- https://github.com/sgl-project/sglang

## 15. Backend, API & Infrastructure Foundation

**Purpose:** Provide stable runtime, persistence, contracts, documentation, and deployment foundations.

Responsibilities:
- TypeScript application structure.
- API contracts and schema validation.
- Database migrations and transaction boundaries.
- Outbox/event delivery.
- Object storage and search.
- Developer tooling, CI, and documentation.
- Backup and disaster recovery.

References:
- https://github.com/fastify/fastify
- https://github.com/drizzle-team/drizzle-orm
- https://github.com/postgres/postgres
- https://github.com/redis/redis
- https://github.com/colinhacks/zod
- https://github.com/microsoft/typespec
- https://github.com/OpenAPITools/openapi-generator
- https://github.com/pact-foundation/pact-js
- https://github.com/backstage/backstage
- https://github.com/open-telemetry/opentelemetry-js

## Cross-domain benchmark projects

Study these as integrated systems, not as dependencies to copy wholesale:
- https://github.com/rugan01/product-engineering-os
- https://github.com/pomazanbohdan/vida-stack
- https://github.com/aleka7sk/PEOS
- https://github.com/AVIDS2/avid-skill

For every candidate, record verification date, commit/tag, license, maintenance signals, technical fit, security findings, adoption mode, and evidence. Never infer license or activity from a README alone.
