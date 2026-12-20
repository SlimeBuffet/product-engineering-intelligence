# Engineering Standards

- Status: Active repository guidance
- Owner: Repository maintainers
- Applies to: All source, tests, infrastructure, documentation, and agent-generated changes

This document defines contribution and design rules. It does not ratify the proposed technology choices in ADR-0001; those remain subject to their stated validation spikes.

## 1. Repository structure

The intended starting layout is a modular monolith:

```text
apps/
  web/                  # Web presentation and user interaction
  api/                  # HTTP composition, authentication, transport
  worker/               # Background consumers when required
packages/
  contracts/            # Versioned schemas and transport-neutral types
  domain/               # Core entities, invariants, and domain services
  database/             # Persistence adapters and migrations
  ai-providers/         # Model provider interfaces and vendor adapters
  agent-gateway/        # External agent protocols and adapters
  observability/        # Logging, metrics, tracing, redaction
docs/
  adr/                  # Architecture decision records
  research/             # Dated, sourced technical research
  runbooks/             # Operational procedures
```

This is a target boundary map, not a requirement to create empty packages. Add a package only when it owns a cohesive capability or an independently testable contract.

## 2. Dependency direction

- `apps/*` may compose domain packages and infrastructure adapters.
- Domain logic must not import from `apps/*`, framework entry points, vendor SDKs, or transport implementations.
- Contracts may depend on schema/validation libraries, but must not depend on application or infrastructure code.
- Persistence, model-provider, agent, and external-service implementations depend inward on stable interfaces; domain logic must not depend outward on their SDKs.
- Cross-domain calls use explicit public interfaces or versioned events. Do not import another domain's private implementation.
- Avoid cyclic dependencies. Shared packages must not become a dumping ground for business logic.

The initial codebase may remain a single deployable application. A package boundary is a code-ownership and dependency boundary, not an automatic microservice boundary.

## 3. Naming and source conventions

Until a language-specific standard is adopted by an ADR:

- Directories and filenames use lowercase kebab-case.
- TypeScript variables and functions use `camelCase`; types, interfaces, and classes use `PascalCase`.
- React components use `PascalCase`; hooks use the `useX` convention.
- Environment variable names use `UPPER_SNAKE_CASE`.
- Boolean names should communicate a predicate, such as `isReady`, `hasAccess`, or `canRetry`.
- Prefer explicit names over unexplained abbreviations.
- Export only what consumers need. Keep implementation details private by default.
- Use named exports for application and domain modules unless a framework convention requires otherwise.

## 4. TypeScript and validation

- Enable strict TypeScript checks when the application scaffold is introduced.
- Avoid `any`. If an external boundary cannot be typed, accept `unknown` and validate it.
- Validate inputs at API, database decoding, model, agent, webhook, and filesystem boundaries.
- Derive static TypeScript types from runtime schemas where practical; do not maintain duplicate handwritten definitions.
- Treat schema changes as compatibility changes. Version externally consumed contracts and document migration behavior.
- Do not use type assertions as a substitute for runtime validation.

## 5. Domain and persistence

- Use stable identifiers for durable entities.
- Every project-owned record must carry or be reachable through an explicit workspace boundary.
- Every query for workspace-owned data must include a workspace scope; never rely on a user-supplied project ID alone as authorization.
- Keep domain invariants in domain services or validated commands, not only in HTTP handlers.
- Use transactions for related state changes.
- Use a transactional outbox when a committed domain change must trigger asynchronous work.
- Event consumers must be idempotent. Retries must not create duplicate business effects.
- Store timestamps in UTC and serialize them as ISO 8601.
- Never overwrite immutable artifact revisions; create a new revision and explicitly move the current pointer.

## 6. API and error conventions

- Keep transport DTOs separate from domain entities.
- Use a stable error envelope with a machine-readable code, human-readable message, and request/correlation ID.
- Do not expose stack traces, SQL details, internal paths, prompts, secrets, or provider credentials to clients.
- Make pagination and sorting explicit for collection endpoints.
- Document externally consumed HTTP contracts and add contract tests for compatibility-sensitive endpoints.

## 7. AI and agent boundaries

- Business modules call internal provider interfaces, never vendor SDKs directly.
- Model output is untrusted until parsed and validated against a schema.
- Invalid or incomplete output must not mutate canonical project state.
- Record provider/model identifiers, latency, token usage, and outcome without leaking sensitive prompt content into general logs.
- Agents receive scoped task context and least-privilege tools. Do not treat prompt instructions as an authorization control.
- Repository code and external agent output must be treated as untrusted.
- The builder that implements a task cannot be the sole reviewer or acceptance authority for that task.

## 8. Security and privacy

- Secrets belong in environment-specific secret stores, not source control or plain-text example files containing real values.
- Commit only placeholder environment examples such as `.env.example`.
- Redact authorization headers, cookies, API keys, tokens, passwords, and sensitive user content from logs and traces.
- Enforce authentication and workspace authorization server-side on every protected request.
- Apply least privilege to database roles, integrations, and agent capabilities.
- Do not enable untrusted code execution until the sandbox threat model and resource/network controls are approved.
- Destructive, external, security-sensitive, and production-impacting actions require explicit policy checks and, where configured, human approval.

## 9. Tests and verification

- Unit tests cover pure domain rules and validation.
- Integration tests cover database constraints, transactions, authorization, and adapter behavior.
- Contract tests cover provider, agent, and public API boundaries.
- End-to-end tests cover critical user journeys after the web application exists.
- Security tests cover cross-workspace access, privilege escalation, secret redaction, and unsafe tool invocation.
- Tests must be deterministic and must not depend on production services or real user data.
- A test result must identify the command, environment, and outcome.

## 10. Change management

- Every implementation change must map to a task issue or an approved maintenance change.
- Architecture changes with cross-module impact require an ADR.
- An ADR records context, decision, alternatives, consequences, status, and validation evidence.
- Keep proposals marked as proposed until the acceptance criteria and validation evidence are met.
- Update the roadmap/backlog whenever dependencies, ownership, or exit criteria change.
- Prefer additive, reversible database migrations. Destructive changes require a documented migration and recovery plan.

## 11. Review and ownership

The repository owner is the default reviewer until additional maintainers are configured. At minimum, request maintainer review for changes affecting authentication, authorization, tenant boundaries, secrets, model-provider data handling, agent execution, sandbox isolation, or production deployment.

No branch protection or required-review policy should be described as active until it has actually been configured and verified in GitHub.
