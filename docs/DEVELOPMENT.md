# Development Guide

## Supported toolchain

The repository baseline is pinned to:

| Tool | Version |
|---|---:|
| Node.js | 26.15.1 LTS |
| npm | 11.21.3 |
| TypeScript | 7.1.2 |
| TypeBox | 1.4.9 |
| Prettier | 3.10.3 |

Node.js 26.15.1 is pinned in .nvmrc. The matching npm version is declared in package.json and installed by CI. The npm engine check is strict; use the repository-pinned toolchain rather than relying on an arbitrary global Node version.

## Fresh clone

1. Install Node.js 26.15.1.
2. Verify Node and npm versions.
3. From the repository root, run npm ci.
4. Copy .env.example to .env and change the local-only PostgreSQL password.
5. Start PostgreSQL with docker compose up -d db.
6. Run npm run db:migrate, then npm run db:status.
7. For API development, copy apps/api/.env.example to apps/api/.env. This file carries the API host/port and DATABASE_URL used by the API process.
8. Run npm run check.
9. Run the API with npm run dev:api.

The unit checks require no external service. PostgreSQL integration tests require the local database service and TEST_DATABASE_ADMIN_URL.

## Common commands

| Command | Purpose |
|---|---|
| npm run format | Format maintained source and configuration files |
| npm run format:check | Verify formatting without changing files |
| npm run lint | Enforce workspace dependency boundaries |
| npm run typecheck | Run strict TypeScript checks |
| npm test | Build workspaces and run contract plus API tests |
| npm run build | Compile contracts, database and API workspaces |
| npm run db:generate | Generate versioned SQL migrations from the Drizzle schema |
| npm run db:check | Check migration journal consistency |
| npm run db:migrate | Apply pending migrations to DATABASE_URL |
| npm run db:status | Print applied, pending and drifted migrations |
| npm run test:integration | Run PostgreSQL tests using disposable databases |
| npm run dev:api | Build and run the API in watch mode |
| npm run check | Run the complete local quality sequence |

## Workspace layout

- apps/* contains deployable application entry points.
- packages/* contains reusable capabilities with explicit module boundaries.
- packages/contracts is the shared versioned runtime-contract package.
- packages/database is the PostgreSQL/Drizzle persistence boundary.
- apps/api is the Fastify transport boundary; it must depend on domain packages only through public workspace entry points.
- Workspace/project identity rules live in packages/domain; PostgreSQL adapters live in packages/database.

A workspace package must expose only its intended public entry point. Do not import another package's private source through relative paths. The architecture guard is executed by npm run lint.

## Contract changes

- Treat schema changes as API compatibility changes.
- Keep schema definitions and inferred TypeScript types in the same source.
- Reject unknown properties at trust boundaries unless a specific contract documents otherwise.
- Bump the contract version or add an explicit compatibility strategy before making breaking external changes.
- Do not place provider SDK objects, secrets, raw prompts, or unredacted tool output in shared contracts.
- Add positive, negative, and boundary tests for every new schema.


## API baseline

- The API binds to HOST and PORT (defaults: 127.0.0.1 and 3001).
- NODE_ENV accepts development, test, or production.
- The server generates request IDs; caller-supplied request IDs are not trusted.
- Every response includes the x-request-id header.
- Health liveness does not depend on downstream services. Readiness checks are injected when a real dependency is introduced.
- Error responses use the shared v1 envelope and never return stack traces or raw internal exception messages.
- Pino structured logs redact authorization, cookie, API-key, password, access-token, refresh-token, and secret paths.
- OpenAPI is available at /openapi.json.
- SIGINT and SIGTERM trigger Fastify's graceful close sequence.

 
## PostgreSQL and migrations

The local Compose service uses the PostgreSQL 18.7 official image. The package pins stable Drizzle ORM 0.45.4, Drizzle Kit 0.31.11, and node-postgres 8.23.1.

- Keep DATABASE_URL and TEST_DATABASE_ADMIN_URL in the ignored root .env file only.
- The Drizzle schema source is packages/database/src/schema.
- Generated SQL, journal and snapshots live under packages/database/drizzle and must be committed with schema changes.
- Use npm run db:generate followed by npm run db:check when changing schema.
- Apply changes with npm run db:migrate; do not use drizzle-kit push for shared or production databases.
- npm run db:status reports pending migrations and detects modified applied migrations.
- Integration tests create uniquely named pei_test_* databases using TEST_DATABASE_ADMIN_URL, then terminate and drop only those generated databases.
- The test harness never drops DATABASE_URL's database.

The migration chain creates the pei schema and platform metadata, then the workspace/project identity and event/outbox foundation. CONV-002 adds workspace/project-scoped conversation and message persistence with database-enforced foreign keys and checks. Requirement and task tables will be introduced with their owning domain tasks.

 
## Workspace and project identity

- A workspace is the tenant boundary. Every project belongs to exactly one workspace.
- A workspace creator receives an owner membership in the same transaction as workspace creation.
- The actor ID is supplied by the authentication resolver; a workspace ID supplied by a client does not grant access.
- Workspace and project reads are scoped by both actor membership and workspace ID. Unauthorized cross-workspace lookups return NOT_FOUND to avoid resource enumeration.
- Members may read/create projects. Only owner/admin roles may update projects or link repository metadata.
- Repository links store credential-free HTTPS GitHub URL metadata only; OAuth tokens and installation secrets belong in the auth/integration secret store, not this table.
- Composite database constraints prevent a repository link from pairing a project ID with a different workspace ID.
- API identity routes are registered behind an injected actor resolver. Until BASE-009 integrates authentication, the default resolver denies all identity API requests with 401.

## Conversation API

The conversation API is registered under the workspace/project namespace:

| Method | Path | Behavior |
|---|---|---|
| POST | `/v1/workspaces/:workspaceId/projects/:projectId/conversations` | Create a conversation |
| GET | `/v1/workspaces/:workspaceId/projects/:projectId/conversations` | List conversations |
| GET | `/v1/workspaces/:workspaceId/projects/:projectId/conversations/:conversationId` | Read a conversation |
| PATCH | `/v1/workspaces/:workspaceId/projects/:projectId/conversations/:conversationId` | Rename an active conversation |
| GET | `/v1/workspaces/:workspaceId/projects/:projectId/conversations/:conversationId/messages` | List messages; optional `limit` is 1–100 and defaults to 50 |
| POST | `/v1/workspaces/:workspaceId/projects/:projectId/conversations/:conversationId/messages` | Append a user message |

All routes require a trusted actor from the server-side authentication resolver. A missing resolver or unauthenticated request returns 401; caller-supplied actor IDs, workspace/project/conversation scope, and message roles are rejected as unknown input fields. Domain operations re-check workspace membership and resource scope in the persistence transaction.

In production, enabling workspace or conversation services without an injected trusted actor resolver makes application startup fail. This is an intentional deployment guard: the current CONV-003 branch exposes resolver injection but does not yet construct the `@pei/auth` OIDC adapter from environment configuration. Complete and test that composition after BASE-009 / PR #40 is integrated; do not deploy the conversation routes to production before then.

User message submissions may include `clientMessageId` to make retries safe. Reusing the same ID with the same content returns the original message; reusing it with different content returns 409. The API does not invoke a model and does not stream assistant responses yet.

