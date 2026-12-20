# ADR-0004: Persistence and Migrations

- Status: Accepted — PostgreSQL and Drizzle ORM for the initial platform baseline
- Date: 2026-12-20
- Decision owners: Project maintainers
- Scope: Canonical transactional persistence for projects, conversations, CPM records, events, tasks, and audit data

## Context

The platform requires relational integrity, transactions, uniqueness constraints, JSON payload support, durable event state, and workspace/project isolation. The database is the source of truth for canonical structured state; caches and search indexes are projections.

## Decision

- Use **PostgreSQL** as the canonical transactional database.
- Use **Drizzle ORM 0.45.4** with the **node-postgres** adapter and **pg 8.23.1** for the initial Node.js runtime.
- Use **Drizzle Kit 0.31.11** for versioned SQL migration generation and journal checks.
- Keep database access behind `packages/database` and repository/service interfaces.
- Use database constraints and transactions to enforce invariants that must survive concurrent requests.
- Implement tenant scoping in every workspace-owned query. Evaluate row-level security as defense in depth; it does not replace application authorization.
- Keep migrations versioned in the repository and run them in CI against an empty, disposable database.
- Use an append-only project event log and transactional outbox for changes that must be processed asynchronously.
- Do not add Redis as a source of truth or introduce a second database before a measured use case requires it.

## Version rationale

Drizzle ORM 0.45.4 is the stable npm release; the 1.0 line is still marked release candidate in the official release notes. Drizzle Kit 0.31.11 is the stable `latest` tag; its 1.0.0-rc.6 line is a separate release candidate. We deliberately select the stable line for the first production-oriented persistence baseline.

The official Drizzle PostgreSQL guide supports both its newer built-in driver and node-postgres. This project uses node-postgres so pool lifecycle, dedicated admin connections for isolated tests, and native PostgreSQL client operations remain explicit.

Sources:

- https://orm.drizzle.team/docs/latest-releases
- https://orm.drizzle.team/docs/get-started-postgresql
- https://orm.drizzle.team/docs/drizzle-kit-migrate
- https://www.npmjs.com/package/drizzle-orm
- https://www.npmjs.com/package/drizzle-kit
- https://www.npmjs.com/package/pg

## Alternatives considered

- **Drizzle's new built-in PostgreSQL driver:** documented for new projects, but the 1.0 release line is currently pre-release; evaluate after stable status.
- **postgres.js:** viable Node.js PostgreSQL client; node-postgres is selected here for explicit Pool and Client APIs needed by lifecycle and test isolation.
- **Prisma:** mature schema and migration tooling, but Drizzle is selected for SQL transparency and explicit query construction.
- **Direct SQL with pg only:** fallback if the ORM introduces migration, type-safety, transaction, or runtime problems.
- **SQLite:** excellent for tests and embedded tools, but not selected as canonical multi-user server persistence.
- **MongoDB:** not selected because core invariants and joins across workspace, project, requirements, artifacts, and task relations are relational.

## Implemented baseline

- `packages/database` provides pooled connections, typed Drizzle access, a transaction helper, and a simple database health probe.
- Migrations use the Drizzle journal and `drizzle.__drizzle_migrations` metadata table.
- `npm run db:status` reports applied, pending, drifted and unknown migrations; SQL hash changes to an already-applied migration are treated as drift.
- `npm run db:migrate` applies pending SQL migrations through Drizzle's PostgreSQL migrator.
- Integration tests create uniquely named disposable databases and remove them after use. They never drop the configured primary database.
- CI starts PostgreSQL 18.7, migrates a clean database, checks status, and runs integration tests against isolated databases.
- The first migration is intentionally small: it creates the `pei` schema and `platform_metadata` table only. Domain tables belong to their respective domain implementation tasks.

## Evidence and validation

- GitHub Actions CI run #106, associated with the merged BASE-011 observability change, passed `npm ci` from the committed lockfile, Drizzle migration-journal checks, migration application to the clean PostgreSQL 18.7 CI database, migration-status inspection, unit tests, PostgreSQL integration tests, and package builds.
- The repository's normal CI therefore verifies the migration and integration-test path against a disposable PostgreSQL database; it is not a production backup/restore or load test.
- Production backup/restore drills, operational rollback exercises, and workload-specific performance measurements remain outstanding before production operations.

## Consequences

- PostgreSQL is the only canonical write database for the initial release.
- Schema changes ship with reviewed SQL migrations and snapshots.
- No ORM-specific types leak into product contracts or the domain layer.
- Runtime applications do not auto-run schema migrations on startup; migrations are a deliberate deployment step.
- The test admin credential is test-only and must never be configured in production applications.
