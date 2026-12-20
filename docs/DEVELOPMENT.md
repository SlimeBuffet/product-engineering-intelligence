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

The first migration creates only the pei schema and platform_metadata table. Workspace, project, conversation, requirement and task tables will be introduced with their owning domain tasks.

 
## Workspace and project identity

- A workspace is the tenant boundary. Every project belongs to exactly one workspace.
- A workspace creator receives an owner membership in the same transaction as workspace creation.
- The actor ID is supplied by the authentication resolver; a workspace ID supplied by a client does not grant access.
- Workspace and project reads are scoped by both actor membership and workspace ID. Unauthorized cross-workspace lookups return NOT_FOUND to avoid resource enumeration.
- Members may read/create projects. Only owner/admin roles may update projects or link repository metadata.
- Repository links store credential-free HTTPS GitHub URL metadata only; OAuth tokens and installation secrets belong in the auth/integration secret store, not this table.
- Composite database constraints prevent a repository link from pairing a project ID with a different workspace ID.
- Protected API routes use the configured `@pei/auth` adapter to derive actor identity from a verified Bearer access token. When no adapter is configured in development/test, the default resolver denies protected requests with 401; production startup requires complete OIDC issuer, audience, and JWKS configuration.

 
## Authentication and authorization

The API uses a replaceable resource-server adapter in `@pei/auth`. Its initial implementation verifies OAuth JWT access tokens using the [RFC 9068 access-token profile](https://www.rfc-editor.org/rfc/rfc9068.html) and a configured remote JWKS endpoint. The verifier requires `typ=at+jwt` or `typ=application/at+jwt`, plus the profile's `client_id` and `jti` claims, to prevent an OpenID Connect ID token from being accepted as an API access token. Providers that issue proprietary JWT access-token formats must use a separately reviewed adapter/profile rather than weakening this verifier. It does not implement an identity-provider login page or issue tokens itself.

Configure these values in `apps/api/.env` or the deployment secret/configuration system:

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `AUTH_ISSUER` | Together with audience and JWKS URL | — | Exact JWT issuer |
| `AUTH_AUDIENCE` | Together with issuer and JWKS URL | — | This API's audience |
| `AUTH_JWKS_URL` | Together with issuer and audience | — | Trusted signing-key set URL |
| `AUTH_ALLOWED_ALGORITHMS` | No | `RS256,ES256` | Asymmetric signing algorithms |
| `AUTH_MAX_TOKEN_AGE_SECONDS` | No | `3600` | Maximum token age, 60–86400 seconds |
| `AUTH_CLOCK_TOLERANCE_SECONDS` | No | `5` | Clock skew allowance, 0–60 seconds |
| `AUTH_JWKS_TIMEOUT_MS` | No | `5000` | Remote signing-key fetch timeout |
| `AUTH_JWKS_CACHE_MAX_AGE_MS` | No | `300000` | Maximum age of a cached signing-key set, 30000–3600000 milliseconds |

- Configure issuer, audience, and JWKS URL together. A partial configuration prevents startup.
- Production startup fails if authentication is not configured. Development/test may omit it, but protected workspace routes still return 401.
- Remote identity/JWKS URLs must use HTTPS. HTTP is accepted only for loopback development/test endpoints.
- Only compact RFC 9068 JWT Bearer access tokens are accepted. The JOSE `typ` header must be `at+jwt` or `application/at+jwt`; `client_id` and `jti` are required. Tokens in cookies, query strings, request bodies, and custom actor headers are not accepted.
- The configured issuer is matched as an exact string, as required by the access-token profile.
- Actor IDs are derived from a SHA-256 digest of issuer plus subject. Membership and workspace roles remain authoritative in PostgreSQL; token scopes do not grant workspace membership.
- A JWKS/network outage fails closed with a generic 503 response. Invalid, expired, wrong-issuer, wrong-audience, or incorrectly signed tokens return 401.
- A cached JWKS may continue trusting a removed signing key until the cache expires. The default window is five minutes; set `AUTH_JWKS_CACHE_MAX_AGE_MS` to match the identity provider's key-revocation requirements.
- Do not place bearer tokens or identity-provider secrets in source control, screenshots, task prompts, or logs.
- The initial baseline does not create browser sessions. Before adding cookie sessions, define HttpOnly/Secure/SameSite, token rotation, logout/revocation, CSRF, and origin protections.
