# Module Boundaries and Dependency Rules

- Status: Active for the initial modular-monolith layout
- Related task: BASE-003
- Enforcement: `node scripts/check-architecture.mjs`

## Package map

| Module | Owns | Allowed internal dependencies |
|---|---|---|
| `contracts` | Versioned runtime schemas and transport-neutral shared contracts | None |
| `domain` | Canonical entities, invariants, domain services, command semantics | `contracts` |
| `auth` | Replaceable identity-provider adapters and token verification | None |
| `observability` | Logging, metrics, tracing, redaction primitives | None |
| `database` | PostgreSQL schema, migrations, persistence adapters | `contracts`, `domain`, `observability` |
| `ai-providers` | Model provider interface and vendor-specific adapters | `contracts`, `observability` |
| `agent-gateway` | Agent registry/protocols and builder adapters | `contracts`, `observability` |
| `web` | User-facing Next.js application | `contracts` |
| `api` | HTTP composition, authentication, authorization, transport mapping | `contracts`, `domain`, `database`, `observability`, `auth`, `ai-providers`, `agent-gateway` |
| `worker` | Background consumers and workflow process composition | `contracts`, `domain`, `database`, `observability`, `ai-providers`, `agent-gateway` |

## Dependency direction

- Dependencies point inward toward contracts and domain rules; adapters never become dependencies of domain logic.
- `contracts` is the lowest-level shared boundary. It must not import domain, infrastructure, web, or API code.
- `domain` may use shared contract primitives, but cannot import database, web, API, model SDKs, agent SDKs, or transport frameworks.
- `database`, `auth`, `ai-providers`, and `agent-gateway` are adapters. They may depend on the stable contracts/domain interfaces they implement, but not on each other's private implementation.
- `web` calls the API over HTTP and shares only versioned contracts with it. It must not import database drivers or server-side provider/agent adapters.
- `auth` is an identity boundary; it must not import the API framework, domain, database, or frontend.
- `api` and `worker` are composition roots. They may depend on the internal modules listed above; app-to-app imports are not allowed.
- Cross-package imports must use the public workspace entry point (`@pei/<package>`), not relative paths into another package's source tree.
- Workspace dependency graphs must be acyclic.

## Enforcement

`scripts/check-architecture.mjs` is a dependency-free static guard for the initial workspace layout. It checks:

1. Allowed package-to-package dependencies.
2. Unknown `@pei/*` workspace imports.
3. Relative imports that cross package boundaries.
4. Forbidden framework/vendor imports in `contracts` and `domain`.
5. Circular workspace dependency graphs.

Tests use Node's built-in test runner:

```bash
node --test scripts/check-architecture.test.mjs
node scripts/check-architecture.mjs
```

The import extractor currently covers common static imports, re-exports, dynamic imports, and `require()` calls. It is deliberately dependency-free so it can run before TypeScript tooling is installed. Once the monorepo is bootstrapped, this guard should be upgraded to use the TypeScript compiler API or a dedicated AST parser to eliminate regex-parser edge cases. CI wiring is delivered with BASE-005.

## Change policy

A new internal dependency requires a change to this map, the guard's module rules, and the relevant tests. Any exception must have a short rationale and an expiry/review condition. Do not use a new shared package as a shortcut around ownership boundaries.
