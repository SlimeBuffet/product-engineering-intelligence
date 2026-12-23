# Product Engineering Intelligence

A conversational, specification-driven platform that turns human product intent into validated product artifacts and coordinated AI-assisted software delivery.

## Vision

Users describe what they want in ordinary language. The platform incrementally discovers intent, maintains a canonical product model, compiles PRD/UX/design/task artifacts, and coordinates external AI builders through bounded, verifiable workflows.

This repository is the implementation home for the platform. It is not a fork or bundle of every referenced open-source project. It adopts compatible components selectively and keeps the product's canonical data model, integration contracts, policy boundaries, and orchestration semantics under this repository's control.

## Core capabilities

1. Conversational product discovery and requirements elicitation.
2. Persistent project context, decisions, provenance, and version history.
3. Canonical Product Model with traceability across requirements, design, tasks, tests, and releases.
4. PRD, architecture, UX, design-system, and Google Stitch prompt compilation.
5. Repository/codebase intelligence for existing projects.
6. Dependency-aware task decomposition and technical task packages.
7. Multi-agent gateway for OpenCode, Muse, Qoder, and compatible agents.
8. Durable orchestration, isolated execution, evidence collection, and quality gates.
9. Release/operations feedback and controlled continuous improvement.
10. Security, governance, auditability, and cost controls.

## Architecture principles

- Conversation is the primary user interface; structured artifacts are maintained in the background.
- The Canonical Product Model (CPM) is the source of truth. Markdown documents are projections, not independent authorities.
- Every requirement and decision has identity, status, provenance, and revision history.
- Every generated task traces to approved requirements and includes dependencies and acceptance criteria.
- Agents are replaceable execution providers; no single model or coding agent is a platform dependency.
- Orchestration is explicit and durable. A model response is not workflow state.
- Build and verification responsibilities are separated. An agent must not self-certify consequential work.
- High-impact and irreversible actions require policy checks and human approval.
- Adopt open-source components only after source, license, security, maintenance, and compatibility review.

## Initial implementation strategy

Start as a modular TypeScript platform with a deterministic core and provider adapters. Introduce separate workers and durable orchestration as the workflows require them. Do not begin with a distributed microservice architecture.

See:

- [Master Architecture](docs/00-MASTER-ARCHITECTURE.md)
- [Intelligence Catalog](docs/01-INTELLIGENCE-CATALOG.md)
- [Canonical Data Model](docs/02-CANONICAL-DATA-MODEL.md)
- [Agent Task Contract](docs/03-AGENT-TASK-CONTRACT.md)
- [Repository Adoption Plan](docs/04-REPOSITORY-ADOPTION-PLAN.md)
- [Implementation Roadmap](docs/05-IMPLEMENTATION-ROADMAP.md)
- [Security and Governance](docs/06-SECURITY-GOVERNANCE.md)
- [Quality Strategy](docs/07-QUALITY-STRATEGY.md)
- [Architecture Decision Records](docs/adr/README.md)
- [Implementation Backlog](backlog/IMPLEMENTATION-BACKLOG.md)
- [Engineering Standards](docs/ENGINEERING-STANDARDS.md)
- [Contribution Guide](CONTRIBUTING.md)
- [Module Boundaries and Dependency Rules](docs/architecture/MODULE-BOUNDARIES.md)

Run the current dependency-free architecture guard and tests with:

```bash
node --test scripts/check-architecture.test.mjs
node scripts/check-architecture.mjs
```

## Development

Requirements and commands are documented in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

The baseline checks run with:

    npm ci
    npm run check

The repository pins Node.js 26.15.1 and npm 11.21.3. The shared contract package is `packages/contracts`.

The Fastify API runs with `npm run dev:api` and exposes `GET /health/live`, `GET /health/ready`, and `GET /openapi.json`. PostgreSQL persistence is implemented behind `packages/database`; start local PostgreSQL with `docker compose up -d db`, then run `npm run db:migrate` and `npm run db:status`.

## Take an idea to execution

The `pei` command takes one product idea through discovery, PRD, UX, architecture and tasks, with an approval after each stage, then tracks test evidence and commits back to each requirement:

    npm ci
    npm run pei -- serve

Open the printed address, describe the idea and follow the stages. It works with an AI provider key or by pasting replies from any AI chat, and can publish tasks as GitHub issues and check commits, pull requests and CI.

See [Product lifecycle](docs/PRODUCT-LIFECYCLE.md) for every command, a worked example, and the current limits.

See also the [changelog](CHANGELOG.md), [security policy](SECURITY.md) and [third-party notices](THIRD-PARTY-NOTICES.md).

## Status

Repository standards, architectural decisions, dependency-boundary checks, the TypeScript workspace, versioned runtime contracts, Fastify API skeleton, and PostgreSQL/Drizzle persistence foundation are implemented. CI runs clean installs, formatting, architecture, TypeScript, unit and PostgreSQL integration tests, migration checks, and builds. A local workspace and command line cover the lifecycle from idea to reviewed task. Product endpoints, authentication, conversational UI, CPM domain tables, agent integrations, and orchestration remain future work.

## Documentation

Start with the [documentation index](docs/README.md) for architecture, implementation roadmap, security governance, development guidance, engineering standards, and architecture decision records.
