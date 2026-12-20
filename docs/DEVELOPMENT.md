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

No AI provider key, database, paid service, or production credential is required for the baseline checks.

## Common commands

| Command | Purpose |
|---|---|
| npm run format | Format maintained source and configuration files |
| npm run format:check | Verify formatting without changing files |
| npm run lint | Enforce workspace dependency boundaries |
| npm run typecheck | Run strict TypeScript checks |
| npm test | Build contracts and run contract tests |
| npm run build | Compile workspace contracts |
| npm run check | Run the complete local quality sequence |

## Workspace layout

- apps/* contains deployable application entry points.
- packages/* contains reusable capabilities with explicit module boundaries.
- packages/contracts is the shared versioned runtime-contract package.

A workspace package must expose only its intended public entry point. Do not import another package's private source through relative paths. The architecture guard is executed by npm run lint.

## Contract changes

- Treat schema changes as API compatibility changes.
- Keep schema definitions and inferred TypeScript types in the same source.
- Reject unknown properties at trust boundaries unless a specific contract documents otherwise.
- Bump the contract version or add an explicit compatibility strategy before making breaking external changes.
- Do not place provider SDK objects, secrets, raw prompts, or unredacted tool output in shared contracts.
- Add positive, negative, and boundary tests for every new schema.
