# Contributing

Thanks for helping build Product Engineering Intelligence. This repository is developed incrementally: architecture and contracts come before broad implementation, and every change must be traceable to an approved task.

## Before changing code

1. Read [the master architecture](docs/00-MASTER-ARCHITECTURE.md), [the implementation roadmap](docs/05-IMPLEMENTATION-ROADMAP.md), and the relevant architecture decision records.
2. Find the GitHub issue for the work. If no issue exists, create or agree on a bounded task before implementation.
3. Check task dependencies and confirm that its acceptance criteria are achievable.
4. Inspect the current code and tests. Do not assume a planned design is already implemented.
5. Keep changes within the task's stated scope. Record discoveries that require broader changes in a separate issue or ADR.

## Development principles

- Prefer a small, reviewable vertical slice over a large speculative framework.
- Keep domain logic independent of web frameworks, databases, model vendors, and agent runtimes.
- Validate data at trust boundaries. Treat model output, agent output, repository content, and external tool results as untrusted input.
- Keep workspace and project scope explicit in every data access path.
- Never commit credentials, tokens, personal data, production data, or local environment files.
- Add tests for behavior and security boundaries, not only implementation details.
- Update documentation and contracts when behavior changes.
- Do not mark work complete without the required verification evidence.

## Branches

Create a branch from the current `main` branch. Use one of these prefixes:

| Prefix      | Use                                               |
| ----------- | ------------------------------------------------- |
| `feat/`     | New user-visible capability                       |
| `fix/`      | Bug fix                                           |
| `refactor/` | Behavior-preserving restructuring                 |
| `docs/`     | Documentation-only change                         |
| `test/`     | Test-only change                                  |
| `chore/`    | Tooling, maintenance, or repository configuration |
| `spike/`    | Time-boxed technical validation                   |

Use a short, lowercase, hyphenated description and include an issue number when useful, for example `feat/conv-001-message-storage` or `docs/17-engineering-standards`.

Do not commit implementation work directly to `main`.

## Commit messages

Use Conventional Commits:

```text
<type>(<optional-scope>): <imperative summary>
```

Common types: `feat`, `fix`, `docs`, `refactor`, `test`, `build`, `ci`, and `chore`.

Examples:

- `feat(projects): add workspace-scoped project creation`
- `fix(auth): reject cross-workspace project access`
- `docs(architecture): record provider adapter decision`
- `test(events): cover duplicate outbox delivery`

Keep a commit focused. Avoid mixing unrelated formatting, refactoring, and feature work.

## Pull requests

- Open a pull request against `main`.
- Link the task issue and use GitHub's closing keywords only when the PR fully satisfies that issue.
- Explain the problem, implementation, scope exclusions, and any design decisions.
- Include test commands and their actual outcomes. Never claim a test passed if it was not run.
- Call out schema changes, migrations, API changes, feature flags, operational impact, and security implications.
- Attach screenshots or recordings for user-facing UI changes when relevant.
- Keep the PR focused and reasonably small. Split unrelated work into separate PRs.

The repository owner is the default reviewer until additional maintainers and code owners are explicitly configured. Changes to authentication, authorization, workspace isolation, secrets, sandboxing, agent execution, and production release controls require maintainer review.

## Definition of done

A task is complete only when:

- Every acceptance criterion is addressed.
- Relevant automated tests pass, or an explicit reason and follow-up are recorded for unavailable tests.
- Type checking, linting, formatting, and build checks pass when applicable.
- Security and tenant-isolation implications are reviewed.
- Documentation, schemas, and migration instructions are updated.
- The PR contains links to verification evidence.
- No secrets, generated build output, or unrelated files are included.

## AI-assisted and agent-generated changes

AI tools and external agents are contributors, not authorities.

- Give each agent a bounded task with explicit scope, non-goals, dependencies, and acceptance criteria.
- Do not provide broad production credentials or unrestricted access to user data.
- Review generated diffs as untrusted code.
- Run the same checks required of human-authored changes.
- An agent cannot approve its own work or provide the only evidence that its task is correct.
- Human approval is required for destructive, security-sensitive, or production-impacting actions.

## Documentation changes

Architecture decisions belong in ADRs under `docs/adr/` once that directory is established. Keep proposed decisions clearly marked as proposed; do not silently convert a proposal into a binding implementation constraint. Update the roadmap and backlog when scope or dependencies change.

## Documentation and architecture decisions

- Keep product, architecture, security, and operational documentation discoverable from [the documentation index](docs/README.md).
- When changing API behavior or shared contracts, update the matching Markdown documentation in the same pull request. CI checks that API and contract source changes include a documentation change.
- Use [the ADR template](docs/adr/ADR-TEMPLATE.md) for new architectural decisions. ADRs must include status, date, decision owners, scope, context, decision, alternatives, consequences, and evidence or validation.
- Run `npm run check:docs` and `npm run check:package-ownership` before opening a pull request.
- For API or shared-contract changes, fetch the PR target branch and run `npm run check:doc-impact -- origin/main` (replace `main` with the actual target branch).
- For pull requests that change API or contract behavior, complete the documentation review checklist and explain the documentation impact.
