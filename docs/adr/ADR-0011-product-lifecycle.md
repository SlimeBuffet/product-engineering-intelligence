# ADR-0011: Stage-gated product lifecycle with derived status

- Status: Proposed pending maintainer review
- Date: 2026-12-23
- Decision owners: Project maintainers
- Scope: the path from a product idea to reviewed implementation tasks

## Context

The platform foundation exists, but no code yet represents requirements, design, tasks or evidence. The main risk is generating documents that lose their connection to the implementation. Authentication and the conversation API are still in review, so this capability should not wait for them.

## Decision

- Model five stages: discovery, PRD, UX, architecture and tasks. Each is an immutable revision with a content hash, pinned to the approved upstream revisions it was derived from.
- Accept model output only after schema validation and cross-reference checks. Return exact problems to the model for a bounded number of repairs.
- Require a named human approval before a stage can feed the next one.
- Derive staleness, task status and requirement status from revisions, evidence and reviews. Do not store them.
- Bind evidence to a hash of the task and its criteria. If either changes, the evidence no longer counts.
- Reject a review by the person or agent who submitted the evidence, and reject acceptance while a criterion lacks a pass.
- When a GitHub repository is connected, require that GitHub knows the commit, that the pull request contains it, and that CI has not failed or is still running, before a task can be accepted.
- Keep the rules in `@pei/domain` as pure functions. Start with a local composition root, `apps/cli`, that stores one JSON file per product and serves a workspace on the loopback interface. The workspace rejects other hosts and origins. The authenticated web application replaces it later.

## Alternatives considered

1. Generate all documents in one model call. Rejected because errors spread between documents and nobody approves the intermediate decisions.
2. Add PostgreSQL tables and HTTP routes first. Deferred because the API denies every request until authentication lands, and the model should be proven before its schema is migrated.
3. Store task and requirement status. Rejected because it can contradict the evidence.
4. Regenerate everything after a change. Rejected in favour of listing affected items and rebasing unchanged content.

## Consequences

- The full path can be exercised and tested without a database, a browser session or a paid provider.
- Names given for approval, submission and review are self-declared in the CLI. Separation of duties is only enforceable once identities come from authentication.
- Without a connected repository, reported commits and test results remain claims. A commit without any CI result is shown to the reviewer but does not block acceptance.
- The JSON file suits one operator. A command that finds the file changed since it was read fails instead of overwriting it.
- A later database adapter can store the same revisions, evidence and reviews without changing the rules.

## Evidence and validation

- Domain tests cover stage gates, inconsistent content, evidence rules, self-review, traceability, change impact, tampering, repair and output escaping.
- CLI, HTTP and browser tests run the family finance example from idea to an accepted task, with a fake AI provider and a fake GitHub API.
- Output quality with a real model has not been evaluated.
