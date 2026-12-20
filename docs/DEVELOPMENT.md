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
4. Run npm run check.
5. To run the API locally, copy apps/api/.env.example to apps/api/.env and run npm run dev:api.

No AI provider key, database, paid service, or production credential is required for the baseline checks. The API has no mandatory external dependency in this phase.

## Common commands

| Command | Purpose |
|---|---|
| npm run format | Format maintained source and configuration files |
| npm run format:check | Verify formatting without changing files |
| npm run lint | Enforce workspace dependency boundaries |
| npm run typecheck | Run strict TypeScript checks |
| npm test | Build workspaces and run contract plus API tests |
| npm run build | Compile contracts and API workspaces |
| npm run dev:api | Build and run the API in watch mode |
| npm run check | Run the complete local quality sequence |

## Workspace layout

- apps/* contains deployable application entry points.
- packages/* contains reusable capabilities with explicit module boundaries.
- packages/contracts is the shared versioned runtime-contract package.
- apps/api is the Fastify transport boundary; it must depend on domain packages only through public workspace entry points.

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
