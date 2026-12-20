# AI Builder Task Contract

## 1. Purpose

Every task sent to an AI builder must be bounded, traceable, self-contained enough to execute, and independently verifiable. Agent-specific prompt formats are rendered from this canonical contract.

## 2. Task lifecycle

proposed → ready → assigned → running → awaiting_review → accepted

Alternative terminal or recovery states:
blocked, failed, cancelled, rejected, superseded.

Only the task service may apply lifecycle transitions. Agent output is evidence, not authority to mark a task accepted.

## 3. Required task fields

```yaml
task_id: TASK-XXXX
project_id: PROJECT-ID
title: Short action-oriented title
objective: Measurable outcome
type: implementation | research | design | test | documentation | operations
priority: critical | high | medium | low
risk: low | medium | high | critical
status: proposed
source_requirements:
  - REQ-XXXX
source_decisions:
  - DEC-XXXX
scope:
  in:
    - Explicit included work
  out:
    - Explicitly excluded work
context_pack:
  artifact_revisions: []
  repository_refs: []
  relevant_paths: []
technical_contract:
  interfaces: []
  constraints: []
dependencies: []
acceptance_criteria:
  - id: AC-1
    statement: Observable completion condition
    verification: automated | manual | both
test_plan: []
expected_deliverables: []
agent_requirements:
  capabilities: []
  allowed_tools: []
  forbidden_actions: []
execution_limits:
  timeout_seconds: 0
  cpu: null
  memory_mb: null
  network_policy: restricted
approval_requirements: []
idempotency_key: stable-key
```

## 4. Task quality requirements

A task is not ready unless:
- Objective describes an observable outcome.
- Scope and non-scope are explicit.
- Requirement/decision traceability is present, or task is classified as approved maintenance.
- Dependencies are valid and acyclic.
- Acceptance criteria are testable.
- Deliverables are specified.
- Agent capability and permission needs are known.
- Risk and approval level are assigned.
- Required context is available at a pinned revision.

Avoid tasks such as "make the application better" or "implement the backend". Split large work by bounded deliverable and interface.

## 5. Context Pack

The task dispatcher builds a minimal, pinned context pack:
- Task contract revision.
- Relevant PRD requirement revisions.
- Architecture decisions.
- API/data contracts.
- Repository commit SHA.
- Relevant source files and tests.
- Coding conventions.
- Related task/evidence references.
- Tool permissions and environment limits.

Do not send the entire repository or entire conversation by default.

## 6. Agent capability contract

An agent adapter must declare:
- Adapter ID and version.
- Agent/runtime name.
- Supported task types and languages.
- Supported operations (submit, status, stream, cancel, collect artifacts).
- Authentication mode.
- Tool permission model.
- Workspace isolation strategy.
- Output format.
- Health/availability.
- Known limitations.

Adapters must not claim unsupported capabilities.

## 7. Execution result contract

An agent returns:
- execution ID and task ID.
- status and timestamps.
- summary of work.
- changed files.
- commit/branch/PR references.
- commands and tests actually run.
- test output/evidence references.
- known limitations.
- blocked items.
- suggested follow-up tasks.

"Tests passed" without a test command, exit status, and evidence is not sufficient.

## 8. Verification and acceptance

- Builders do not self-certify consequential tasks.
- Verification runs against the exact commit or artifact revision.
- Acceptance criteria are mapped to verification evidence.
- Failed criteria create a revision/rework task.
- Reviewers can be human or independent reviewer agents, subject to policy.
- Merge, release, destructive migrations, and production operations obey human approval policy.

## 9. Parallel execution

Tasks may run in parallel only when:
- Dependency graph permits it.
- Shared interfaces are pinned.
- Workspaces are isolated.
- Shared resource limits are respected.
- Integration strategy is defined.

Prefer contract-first implementation when frontend and backend are developed concurrently.

## 10. Adapter-specific renderers

Maintain one canonical task schema. Render it to:
- OpenCode task brief.
- Muse task brief.
- Qoder task brief.
- Claude Code task brief.
- Generic agent JSON/Markdown.
- MCP/A2A task request where supported.

Do not fork the task truth per builder.
