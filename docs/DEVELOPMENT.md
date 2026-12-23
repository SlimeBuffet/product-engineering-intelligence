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
| npm test | Build workspaces and run contracts, API, and AI provider unit tests |
| npm run build | Compile reusable packages, API, and web workspaces |
| npm run db:generate | Generate versioned SQL migrations from the Drizzle schema |
| npm run db:check | Check migration journal consistency |
| npm run db:migrate | Apply pending migrations to DATABASE_URL |
| npm run db:status | Print applied, pending and drifted migrations |
| npm run test:integration | Run PostgreSQL tests using disposable databases |
| npm run dev:api | Build and run the API in watch mode |
| npm run dev:web | Start the Next.js workspace shell |
| npm run test:e2e | Run Playwright browser smoke tests for the web workspace |
| npm run check | Run the complete quality sequence, including browser smoke tests |

## Workspace layout

- apps/* contains deployable application entry points.
- packages/* contains reusable capabilities with explicit module boundaries.
- packages/contracts is the shared versioned runtime-contract package.
- packages/database is the PostgreSQL/Drizzle persistence boundary.
- apps/api is the Fastify transport boundary; it must depend on domain packages only through public workspace entry points.
- apps/web is the Next.js App Router presentation boundary; it must not duplicate authentication, authorization, or domain rules.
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

## AI provider adapter

The `@pei/ai-providers` workspace package exposes a provider-neutral interface, model registry, deterministic mock adapter, and an OpenAI-compatible HTTP adapter. Business modules should depend on the internal interface and must not import vendor SDKs directly.

- Configure `AI_OPENAI_COMPATIBLE_BASE_URL` and `AI_OPENAI_COMPATIBLE_API_KEY` in the server environment. Keep the key out of frontend configuration, source control, task artifacts, and logs.
- The adapter accepts HTTPS endpoints. Plain HTTP is allowed only for loopback development endpoints such as `127.0.0.1`.
- `AI_OPENAI_COMPATIBLE_MODELS` optionally restricts enabled model IDs using a comma-separated allowlist.
- `AI_OPENAI_COMPATIBLE_TIMEOUT_MS` defaults to 60000 and is bounded to 100–600000 milliseconds.
- Generation supports text messages and JSON-object response mode. Streaming uses server-sent events and reports a normalized completion record with model identity, latency, and token usage when the provider supplies it.
- Provider errors use stable codes and do not copy raw upstream response bodies into public error messages.
- The mock adapter is deterministic and requires no paid API or external network service; it is used by unit/contract tests.

The first adapter intentionally does not claim support for tool calling, image/audio inputs, embeddings, or provider-specific fine-tuning. Add those capabilities through explicit interface changes and adapter contract tests rather than leaking vendor fields into application modules.


## Web workspace

`apps/web` is the user-facing Next.js App Router shell. It owns layout, navigation, responsive presentation, and browser interactions. Authentication, authorization, workspace membership, and product rules remain server-owned responsibilities.

Run the web shell from the repository root with `npm run dev:web`. It currently uses explicitly labelled demo workspace/project data; it does not persist conversations, call the API, or establish an authenticated session. The composer remains disabled until the authenticated conversation API and browser session are integrated.

Browser smoke tests use Playwright Chromium. Install it locally with `npx playwright install chromium`, then run `npm run test:e2e`. CI installs Chromium with operating-system dependencies and runs the same tests after the quality-gate build.

The preview routes are generated only for known demo workspace/project combinations and return HTTP 404 for unknown combinations. This is static preview behavior, not an authentication or authorization control. Protected API operations must continue to verify the actor and workspace/project membership server-side.

The shell includes loading, error, not-found, empty, and access-restricted presentation states. Extend it with semantic landmarks, visible keyboard focus, reduced-motion support, and responsive navigation; do not import database or domain implementation modules into the browser application.

## Structured model output

The `@pei/ai-providers` package exposes `generateStructuredOutput` for validating model-generated JSON against a caller-provided TypeBox schema.

- Provide an explicit `schemaVersion`; the validated result records that version with request/provider/model metadata.
- Responses are size-bounded before JSON parsing. Repair attempts are bounded to one through three generations (two by default).
- The next generation callback receives the prior raw response and machine-readable validation issues in memory so the caller can construct a repair request. Provider/network errors are propagated and are not retried as schema failures.
- Invalid JSON, unknown fields, missing required fields, invalid enums and scalar type mismatches are rejected. The helper does not strip Markdown fences, coerce values, or clean data into conformance.
- Successful results and validation errors do not retain raw model text. Do not log or persist the transient `previousOutput` passed to a repair callback. Any separate retention must be explicit, access-controlled and governed by the project's data-retention policy.
- This helper validates shape, not business meaning. Only domain services may apply validated data to the canonical product model, after authorization and domain-invariant checks.
- The deterministic mock provider can be used to test valid, invalid, repair and cancellation paths without a paid provider API.

## Product lifecycle workspace

`apps/cli` contains the `pei` command and the local workspace. See [Product lifecycle](PRODUCT-LIFECYCLE.md) for use. `npm run test:e2e:cli` drives the workspace in Chromium; set `PLAYWRIGHT_CHROMIUM_PATH` to use an installed browser.
