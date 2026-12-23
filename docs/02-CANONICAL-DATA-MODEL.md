# Canonical Product Model (CPM)

## 1. Purpose

The CPM is the authoritative, versioned representation of a product project. Conversation messages are evidence and inputs; generated Markdown/JSON documents are projections. Neither raw chat nor generated documents independently override accepted CPM records.

## 2. Core entities

### Workspace
Tenant boundary, membership, policies, quotas, and settings.

### Project
Product identity, name, description, lifecycle state, repository links, and project settings.

### Conversation / Message
User and assistant messages, tool events, attachments, timestamps, and references to resulting project events.

### Project Fact
A durable statement about the project, with type, value, source, confidence, validity, and supersession state.

### Requirement
A stable product or engineering need with:
- ID and project ID.
- Type: business, functional, non-functional, UX, security, data, operational, constraint.
- Statement and rationale.
- Status: proposed, confirmed, rejected, superseded, deferred.
- Priority and risk.
- Source message/research/decision.
- Acceptance criteria.
- Owner and timestamps.

### Decision
An explicit decision with context, alternatives, chosen option, rationale, consequences, approver, and superseded decision reference.

### Artifact
A logical document or generated product artifact: brief, PRD, ADR, architecture map, API contract, sitemap, user flow, design system, screen spec, prompt, test plan, release record.

### Artifact Revision
Immutable revision with content hash, schema version, source entity IDs, compiler version, model/provider metadata when generated, and creation timestamp.

### Relation
Typed links such as derives_from, satisfies, depends_on, supersedes, implements, tests, validates, renders, and references.

### Epic / Task / Subtask
Executable work items with stable IDs, scope, non-scope, estimate, priority, status, dependencies, requirement links, technical context, acceptance criteria, and verification evidence.

### Agent / Agent Capability
External builder identity, adapter type, supported operations, tools, permissions, resource limits, and health.

### Workflow / Execution
Durable workflow identity, state, correlation IDs, retries, checkpoints, approvals, agent assignments, and execution evidence.

### Evidence
Immutable pointer to a test result, log, commit, diff, screenshot, report, or external verification result.

## 3. Requirement provenance

Every requirement must include:
- source kind (conversation, research, repository, telemetry, human decision).
- source ID and URI where applicable.
- created by (user, agent, system).
- confidence only for inferred/proposed content.
- status and approval metadata.
- timestamps and revision relation.

Never mark a model inference as user-confirmed.

## 4. Decision states

- proposed
- accepted
- rejected
- superseded

Decisions are append-only records. Corrections create a new decision referencing the older one.

## 5. Artifact lifecycle

Artifacts use immutable revisions:
1. Compiler reads a consistent CPM snapshot.
2. Compiler generates output.
3. Validator checks output schema and source references.
4. New revision is stored with content hash and compiler provenance.
5. Revision becomes current only through an explicit pointer update.
6. Prior revisions remain retrievable.

A stale artifact is one whose source dependencies have changed since compilation.

## 6. Change impact

A CPM mutation emits a domain event. The impact analyzer traverses typed relations to find affected artifacts, tasks, tests, and releases. It creates an impact proposal; policy decides whether updates can proceed automatically or require review.

Avoid blind regeneration. A change should invalidate only derived outputs that depend on the changed entity.

### Implemented baseline

The first executable subset of this model is described in [Product lifecycle](PRODUCT-LIFECYCLE.md). It covers immutable stage revisions, approvals, requirement traceability, task evidence and reviews. It is stored in a local file; the PostgreSQL tables below are not implemented yet.

## 7. Suggested PostgreSQL domains

Initial logical tables:
- workspaces
- workspace_members
- projects
- project_repositories
- conversations
- messages
- attachments
- project_facts
- requirements
- requirement_revisions
- decisions
- artifacts
- artifact_revisions
- artifact_dependencies
- relations
- epics
- tasks
- task_dependencies
- task_requirement_links
- agent_profiles
- agent_capabilities
- agent_assignments
- workflows
- workflow_events
- executions
- approvals
- evidence
- project_events
- outbox_events
- audit_events
- model_calls
- provider_usage

Use UUID/ULID stable identifiers. Enforce workspace/project scope in every query and consider PostgreSQL row-level security as defense in depth.

## 8. Event and consistency model

Use a transactional outbox when domain changes must trigger workflow processing:
- Write entity updates and outbox event in one database transaction.
- Worker publishes/processes the event idempotently.
- Consumers persist processed event IDs or idempotency keys.
- Retries must not create duplicate artifacts, tasks, or executions.

Event payloads should reference canonical entity IDs and revision IDs, not duplicate large mutable content.

## 9. State is not duplicated

Do not store a manually editable "current status" in multiple tables when it can diverge. Store authoritative state transitions and derive dashboards/projections from them.

## 10. Data retention and privacy

Define retention per data class:
- User chat and attachments.
- Project artifacts.
- Execution logs.
- Model inputs/outputs.
- Security/audit records.
- Temporary sandbox files.

Support deletion/export policies while preserving required audit integrity. Redact secrets and sensitive values before model calls and telemetry.

 
## Workspace and project identity model

- `workspaces` define the tenant boundary and have globally unique slugs.
- `workspace_memberships` maps an authenticated external actor subject to a workspace role (`owner`, `admin`, or `member`). The actor subject is opaque; account identity mapping belongs to the authentication subsystem.
- `projects` are owned by exactly one workspace and use a unique slug within that workspace. Every project query or mutation includes both `workspace_id` and `project_id`.
- `project_repositories` stores repository metadata with a composite foreign key to (`workspace_id`, `project_id`). GitHub is the first supported provider; no credentials are stored.
- Creating a workspace and its owner membership is atomic.
- Membership is checked in the same database transaction as workspace/project mutations. A client-supplied workspace ID is a selector, never proof of authorization.


## Conversation and message contract baseline

The initial conversation contract is scoped to exactly one workspace and one project. A conversation has an active or archived lifecycle state, an optional title, and creation/update timestamps. Its reference carries the workspace, project, and conversation IDs together so callers cannot accidentally address a conversation without its tenant and project context.

Persisted messages belong to one conversation and repeat the workspace/project scope for explicit authorization and query boundaries. The initial persisted roles are user, assistant, and tool. The initial text-content contract is bounded to 40,000 characters; attachment references and multimodal content are deferred to the attachment-ingestion task.

User-facing create inputs intentionally do not accept a role, actor ID, workspace ID, project ID, or conversation ID. Future API handlers must derive the actor from the authenticated session and resource scope from the authorized route context. The optional client message ID is a deduplication key for retries; persistence code must enforce its uniqueness within the relevant conversation scope.

Conversation updates currently allow title changes only. Archive/restore actions, message streaming and cancellation, tool-call transport, and attachment ingestion remain separate implementation tasks. These schemas define runtime boundaries only; they do not imply that persistence or HTTP handlers exist.

## Conversation persistence baseline

The conversation persistence implementation adds two tenant-scoped tables:

- `conversations` references the exact (`workspace_id`, `project_id`) pair and has an active/archived lifecycle.
- `conversation_messages` references the exact (`workspace_id`, `project_id`, `conversation_id`) tuple. The database rejects messages whose conversation belongs to another project or workspace.

Message roles are constrained to user, assistant, and tool. Text content is non-empty and limited to 40,000 characters. The optional `client_message_id` is unique within a conversation, allowing safe retries without imposing global uniqueness across users or projects. Messages are listed in deterministic `created_at`, then ID order.

The domain service requires workspace membership and an existing active workspace/project before creating a conversation. It derives message role and all scope IDs server-side. Reusing a client message ID with the same content returns the existing message; reusing it with different content is a conflict. Archived conversations remain readable but cannot be renamed or receive new messages.

The persistence/domain layer is implemented in [PR #52](https://github.com/SlimeBuffet/product-engineering-intelligence/pull/52), now merged into main. The authenticated v1 HTTP routes for listing, creating, reading, and renaming conversations and for listing/adding user messages are proposed in [CONV-003 / Issue #53](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/53). Routes receive their actor from the server authentication resolver and use the same domain membership checks; caller-supplied actor IDs and message roles are not accepted. Model invocation, streaming, cancellation, attachments, archive/restore endpoints, and retention/deletion policies remain out of scope.


## Conversation history pagination

Conversation history uses a versioned, workspace/project/conversation-scoped cursor over the stable `(created_at, id)` chronology. The initial page contains the newest messages in chronological order; `before` loads the immediately preceding older page. The existing composite chronology index covers workspace, project, conversation, creation time and message ID, so no migration is required. Offset pagination and unbounded message reads are not used.
