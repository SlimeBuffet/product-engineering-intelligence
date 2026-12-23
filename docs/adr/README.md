# Architecture Decision Records

ADRs record decisions that affect system structure, technology, contracts, or operational risk. Proposed decisions are not implementation mandates.

## Status definitions

- **Proposed** — preferred direction, but evidence or an explicit approval gate is still outstanding.
- **Accepted** — decision is approved for implementation. Any required validation evidence is linked.
- **Deprecated** — no longer recommended for new work; retained for historical context.
- **Superseded** — replaced by a later ADR.

## Decision index

| ADR                                                        | Decision                                                    | Status                                                               |
| ---------------------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------- |
| [0001](../08-ADR-0001-INITIAL-TECHNICAL-BASELINE.md)       | Initial technical baseline overview                         | Proposed                                                             |
| [0002](ADR-0002-runtime-and-application-platform.md)       | Node.js, web, API, and workspace platform                   | Accepted with version pinning at implementation                      |
| [0003](ADR-0003-contract-validation.md)                    | Runtime contract validation                                 | Proposed pending implementation spike                                |
| [0004](ADR-0004-persistence-and-migrations.md)             | PostgreSQL and data-access strategy                         | PostgreSQL accepted; ORM proposed                                    |
| [0005](ADR-0005-workflow-and-event-processing.md)          | Event processing and durable workflow boundary              | Accepted for Phase 0–1; Temporal deferred                            |
| [0006](ADR-0006-workspace-project-identity.md)             | Tenant boundary, membership roles, and project scoping      | Accepted for the initial identity model                              |
| [0007](ADR-0007-observability-baseline.md)                 | API logs, metrics, request correlation, and tracing         | Accepted for the initial API baseline                                |
| [0008](ADR-0008-authentication-and-authorization.md)       | Replaceable OIDC JWT resource-server adapter                | Proposed pending independent security review and live IdP smoke test |
| [0009](ADR-0009-ai-provider-adapter.md)                    | Provider-neutral AI adapter and OpenAI-compatible transport | Proposed pending CI and maintainer review                            |
| [0010](ADR-0010-structured-output-validation.md)           | Provider-neutral structured model output validation         | Proposed pending CI and maintainer review                            |
| [0011](ADR-0011-product-lifecycle.md)                      | Stage-gated product lifecycle with derived status           | Proposed pending maintainer review                                   |
| [0012](ADR-0012-browser-authentication-session-and-bff.md) | Browser authentication, session, and BFF boundary           | Proposed pending BASE-009 security gates                             |
| [0013](ADR-0013-design-intelligence.md)                    | Design intelligence from reviewed references                | Proposed pending maintainer review                                   |

## Required ADR sections

Each ADR must include context, decision, alternatives, consequences, status, and evidence. A decision that depends on an unrun benchmark, integration test, security review, or operational exercise must remain Proposed until that evidence is recorded.

## ADR template and required structure

Create new decisions from [ADR-TEMPLATE.md](ADR-TEMPLATE.md). Keep one decision per ADR and record the current status, date, owners, scope, context, decision, alternatives considered, consequences, and evidence or validation.

CI checks these required sections and validates internal Markdown links. Update the index whenever an ADR is added, superseded, or deprecated.
