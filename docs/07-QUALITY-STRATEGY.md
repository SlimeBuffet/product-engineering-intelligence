# Quality & Verification Strategy

## 1. Quality model

AETHER-free product-engineering-intelligence is evaluated across five independent dimensions:
1. Product correctness.
2. Artifact/traceability correctness.
3. Design and UX quality.
4. Engineering correctness.
5. Operational and security safety.

## 2. Verification separation

The agent or workflow that implements a change cannot be the sole authority that accepts it. Use deterministic checks wherever possible and an independent reviewer for subjective or high-risk criteria.

## 3. Test layers

### Unit
Domain invariants, parsers, compilers, validators, state transitions, permission checks.

### Contract
API schemas, event schemas, agent adapter contracts, provider adapters, tool input/output.

### Integration
Database transactions, outbox processing, storage, provider interactions, workflow activities.

### End-to-end
Chat-to-requirement flow, PRD generation, task handoff, agent execution and result ingestion.

### Security
Authorization tests, workspace isolation, prompt injection cases, secret redaction, dependency and image scanning, sandbox controls.

### Visual/accessibility
Playwright screenshots, responsive viewport checks, accessibility scans, design-token consistency.

## 4. AI evaluation

Maintain golden datasets for:
- Natural language → structured requirements.
- Clarification selection.
- Requirement status/provenance.
- PRD coverage.
- Conflict detection.
- UX screen coverage.
- Stitch prompt quality.
- Task decomposition quality.
- Repository context selection.
- Agent failure diagnosis.

Every evaluation case should include:
- input and pinned context.
- expected invariants or acceptable outputs.
- evaluator type (deterministic, model-assisted, human).
- baseline version.
- score and failure notes.

Model-graded evaluations require calibrated rubrics and human spot-checks. Do not use a model score as the only release gate.

## 5. Task acceptance

A task passes only when:
- all mandatory acceptance criteria are mapped to evidence.
- relevant tests ran against the exact commit/artifact.
- test exit status and logs are recorded.
- lint/typecheck/build gates pass where applicable.
- reviewer decision is recorded.
- known limitations are documented.

## 6. Metrics

Track:
- requirement provenance coverage.
- artifact freshness and dependency coverage.
- task readiness rate.
- task acceptance rate.
- first-pass verification rate.
- rework/retry rate.
- agent timeout/failure rate.
- escaped defects.
- median and p95 workflow latency.
- model token/cost per accepted artifact and task.
- sandbox utilization.
- approval wait time.

Set numerical SLOs only after collecting representative baseline data.

## 7. CI baseline

Each package should support applicable commands:
- format check.
- lint.
- typecheck.
- unit tests.
- contract tests.
- build.
- security/dependency scans.

Run database integration tests with ephemeral test databases. Keep tests deterministic and do not require paid AI API calls for the default CI path.

## 8. Visual evaluation

For generated screens:
- compare against screen specification.
- inspect screenshot at pinned viewport sizes.
- validate required elements and interaction states.
- check responsive behavior and accessibility.
- compare design token/component usage.
- record reviewer notes and source prompt revision.

## 9. Failure handling

Failures must be classified:
- input/requirement ambiguity.
- model/provider error.
- schema/validation error.
- tool/adapter error.
- sandbox/runtime error.
- test failure.
- integration conflict.
- policy/approval block.

Retry only transient and idempotent failures. Do not retry semantic failures with the same inputs indefinitely.
