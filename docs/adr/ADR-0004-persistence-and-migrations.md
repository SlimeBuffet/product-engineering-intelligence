# ADR-0004: Persistence and Migrations

- Status: PostgreSQL accepted; ORM and driver remain Proposed pending spike
- Date: 2026-12-20
- Decision owners: Project maintainers
- Scope: Canonical transactional persistence for projects, conversations, CPM records, events, tasks, and audit data

## Context

The platform requires relational integrity, transactions, uniqueness constraints, JSON payload support, durable event state, and workspace/project isolation. The database is the source of truth for canonical structured state; caches and search indexes are projections.

## Decision

- Use **PostgreSQL** as the canonical transactional database.
- Keep database access behind a persistence package and repository/service interfaces.
- Use database constraints and transactions to enforce invariants that must survive concurrent requests.
- Implement tenant scoping in every workspace-owned query. Evaluate row-level security as defense in depth; do not treat it as a replacement for application authorization.
- Keep migrations versioned in the repository and run them in CI against an empty database.
- Use an append-only project event log and transactional outbox for changes that must be processed asynchronously.
- Do not add Redis as a source of truth or introduce a second database before a measured use case requires it.

## ORM status

**Drizzle ORM remains Proposed.** It is a candidate because its schema-first TypeScript model and SQL-oriented query style align with this project. The current official PostgreSQL quick-start documents both its newer built-in PostgreSQL driver and the node-postgres/postgres.js adapters. The installation examples currently use release-candidate tags (`@rc`), so we will not silently adopt a release-candidate dependency as the production baseline.

Candidate adapters for the spike:

1. Stable Drizzle ORM with node-postgres (`pg`).
2. Stable Drizzle ORM with postgres.js.
3. Drizzle's newer built-in PostgreSQL driver if and when its release status is suitable for production.

Official documentation: https://orm.drizzle.team/docs/get-started-postgresql and https://orm.drizzle.team/docs/migrations

## Alternatives considered

- **MySQL:** a capable relational database, but PostgreSQL offers a strong fit for relational constraints, JSONB, and future row-level security.
- **SQLite:** excellent for tests and embedded/local tools, but not selected as the canonical multi-user server database.
- **MongoDB:** not selected because core invariants and joins across workspace, project, requirements, artifacts, and task relations are relational.
- **Prisma:** mature schema and migration tooling, but Drizzle is the preferred candidate for SQL transparency and explicit query construction.
- **Direct SQL with pg only:** viable and will be the fallback if the Drizzle spike reveals migration, type-safety, transaction, or runtime problems.

## Required validation spike

Before accepting the ORM/driver choice, BASE-007 must demonstrate:

1. Empty database migration and migration-status inspection.
2. Transaction rollback and atomic multi-table writes.
3. UUID keys, JSONB, unique constraints, foreign keys, indexes, and timestamp handling.
4. Connection pool lifecycle and graceful shutdown.
5. Integration tests against a disposable PostgreSQL database.
6. Workspace-scoped reads and cross-workspace rejection.
7. Reproducible migration generation with the selected package versions.

## Consequences

- PostgreSQL is the only canonical write database for the initial release.
- Schema changes must ship with migrations and test coverage.
- No ORM-specific types may leak into domain contracts.
- ORM adoption remains gated by an executable spike; use direct SQL rather than a pre-release dependency if necessary.
