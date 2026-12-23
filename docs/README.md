# Documentation Index

This index is the starting point for product, architecture, security, and engineering documentation in Product Engineering Intelligence (PEI).

## Architecture and product

| Document                                               | Purpose                                                                 |
| ------------------------------------------------------ | ----------------------------------------------------------------------- |
| [Master Architecture](00-MASTER-ARCHITECTURE.md)       | System boundaries, major components, and architectural direction.       |
| [Implementation Roadmap](05-IMPLEMENTATION-ROADMAP.md) | Phases, milestones, dependencies, and delivery sequencing.              |
| [Security and Governance](06-SECURITY-GOVERNANCE.md)   | Security boundaries, governance expectations, and operational controls. |
| [Development Guide](DEVELOPMENT.md)                    | Local setup, developer workflow, and common commands.                   |
| [Web Workspace](WEB-WORKSPACE.md)                      | Next.js workspace shell, responsive UI states, and browser smoke tests. |
| [Product Lifecycle](PRODUCT-LIFECYCLE.md)              | Idea-to-execution stages, approvals, evidence, traceability, and CLI.   |
| [Engineering Standards](ENGINEERING-STANDARDS.md)      | Coding, testing, review, and quality expectations.                      |

## Architecture decisions

See the [ADR index](adr/README.md) for accepted, proposed, deprecated, and superseded decisions.

New decisions must use the [ADR template](adr/ADR-TEMPLATE.md). Each ADR records its status, date, owners, scope, context, decision, alternatives, consequences, and evidence or validation.

## Change documentation

API and shared contract changes must update the relevant documentation in the same pull request. The pull request template includes a documentation-impact checklist, and CI rejects API/contract source changes that do not include a Markdown documentation update.

Run the local documentation checks before opening a pull request:

```bash
npm run check:docs
npm run check:package-ownership
npm test
```
