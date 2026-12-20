# ADR-0002: Runtime and Application Platform

- Status: Accepted with exact patch versions pinned in the implementation lockfile
- Date: 2026-12-20
- Decision owners: Project maintainers
- Scope: Initial runtime, web application, API framework, and workspace package manager

## Context

The first release needs a locally runnable web workspace and API with a shared contract layer. The runtime must be supported by both the frontend framework and API framework, work on Windows/WSL and Linux, and avoid unnecessary infrastructure.

## Decision

1. **Runtime: Node.js 26 LTS.** Pin the selected patch release in .nvmrc and declare the supported major in engines.
2. **Workspace manager: npm workspaces initially.** Keep one root lockfile and keep apps/packages in explicitly declared workspaces. Re-evaluate pnpm only if install performance, strict dependency isolation, or workspace ergonomics create measurable problems.
3. **Web: Next.js 16 App Router.** Use React and TypeScript. Prefer server components by default and add client components only where interaction or browser APIs require them.
4. **API: Fastify 5.** Keep it as a separately runnable application in the modular monolith. Use Fastify plugins and route modules rather than a second HTTP framework.
5. **Architecture: modular monolith.** Deploy web and API separately if useful, but keep domain packages transport- and framework-neutral. Background workers are introduced when there is a real asynchronous consumer.

Exact package patch versions must be recorded in the lockfile when the application scaffold is committed. Do not use floating latest dependencies in source manifests.

## Initial pinned toolchain

The repository bootstrap pins Node.js 26.15.1 LTS and npm 11.21.3. The initial development toolchain pins TypeScript 7.1.2, TypeBox 1.4.9, and Prettier 3.10.3. TypeScript 7 uses platform-specific compiler packages; the lockfile explicitly includes Linux x64, Windows x64, and macOS x64/ARM64 binaries so clean installs work across supported developer and CI environments. The web and API framework dependencies will be pinned when their respective application workspaces are introduced.

## Alternatives considered

- **Node.js 24 LTS:** supported and viable, but Node.js 26 is Active LTS as of this ADR date and has a longer planned support window.
- **Bun or Deno:** capable runtimes, but choosing them would add compatibility questions across the selected framework and tooling ecosystem without a current product benefit.
- **pnpm:** strong monorepo ergonomics and strict dependency isolation. Deferred initially to minimize setup friction; npm workspaces are sufficient for the first bounded set of packages.
- **NestJS:** more prescriptive dependency-injection and module conventions. Fastify is selected directly to keep transport composition smaller and avoid framework lock-in in the domain.
- **Hono:** attractive for lightweight and edge-first APIs, but this platform currently targets a Node.js service with plugin encapsulation and long-lived database connections.
- **Microservices from day one:** rejected due to operational overhead and the absence of independent scaling requirements.

## Evidence and compatibility

- Node.js 26.x entered Active LTS on 2026-10-28 with planned end-of-life 2029-04-30: https://github.com/nodejs/Release
- Node.js 26.15.1 was released on 2026-12-17 and bundles npm 11.21.3: https://nodejs.org/en/blog/release/v26.15.1 and https://nodejs.org/en/download/archive/v26.15.1
- Next.js 16 is listed as Active LTS. Its upgrade documentation requires Node.js 20.9 or newer and TypeScript 5.1 or newer: https://nextjs.org/support-policy and https://nextjs.org/docs/app/guides/upgrading/version-16
- Fastify 5 documentation states Node.js 20+ support: https://fastify.dev/

This is a documentation-level compatibility check. The Node/npm bootstrap is pinned in BASE-005; clean-install, package build, and CI evidence remain pending until the workflow completes.

## Consequences

- The project will use Node.js tooling end-to-end for the web and API applications.
- Node and package-manager versions must be pinned and checked in CI.
- Framework-specific code stays in apps/web and apps/api; domain and contract packages remain independently testable.
- The API must not reimplement Next.js routing or use Next.js route handlers as a second backend surface.
- No separate worker process is required until outbox consumers or durable background tasks exist.

## Validation remaining

- BASE-005 must prove a clean install, typecheck, tests, and production build in CI.
- BASE-006 must prove API startup, health endpoints, and graceful shutdown.
- Node 26 compatibility must be exercised in CI; local developers may use another supported runtime only if the CI baseline remains authoritative.

## Validation evidence and current status

BASE-005 and BASE-006 are complete on `main`. Their runtime and application-platform boundaries are now exercised by the repository's normal CI gates, including formatting, architecture checks, TypeScript, unit tests, PostgreSQL integration tests, and package builds. The initial local-development and deployment assumptions remain subject to revalidation when a production hosting target is selected.
