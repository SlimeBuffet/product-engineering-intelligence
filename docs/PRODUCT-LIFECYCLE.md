# Product Lifecycle

`npm run pei` takes one product idea from discovery to reviewed implementation tasks. The design is recorded in [ADR-0011](adr/ADR-0011-product-lifecycle.md).

## Start

Install Node.js 26.15.1 or a later 26 release, then:

```bash
npm ci
npm run pei -- serve
```

Open the printed address. The workspace listens only on this computer, has no login, and stores products in `products/`, which Git ignores. Use `serve <directory> --port <port>` to change either. Back up the directory yourself.

The interface is in Indonesian. Documents follow the language of the idea, with English headings.

### Settings

Copy `.env.example` to `.env`, set what you need, and restart. Everything is optional.

| Setting | Enables |
|---|---|
| `AI_OPENAI_COMPATIBLE_BASE_URL`, `AI_OPENAI_COMPATIBLE_API_KEY`, `PEI_MODEL` | Generating stages directly |
| `AI_OPENAI_COMPATIBLE_TIMEOUT_MS=300000` | Enough time for whole documents |
| `PEI_MAX_OUTPUT_TOKENS` | A larger output limit, if the model stops early |
| `GITHUB_TOKEN` | Publishing issues and checking evidence |
| `STITCH_API_KEY` | Drawing approved screens with Google Stitch |

Without an AI key, copy the prompt into any AI chat and paste the JSON reply back. It passes the same checks.

## Stages

| Stage | Built from | Contains |
|---|---|---|
| `discovery` | The idea | Problem, users, competitors, opportunities, assumptions, open questions |
| `prd` | Discovery | Goals, user stories, requirements, acceptance criteria |
| `ux` | PRD | Sitemap, flows, screens, design system |
| `architecture` | PRD, UX | Components, data model, API, security, decisions, infrastructure |
| `tasks` | PRD, UX, architecture | Dependency-ordered tasks linked to criteria and design items |

Each stage must be approved before the next one starts. A stage is rejected if it refers to something that does not exist, leaves a required criterion without a task, or contains a dependency loop.

## Try the example from the command line

This needs no AI provider. The content in `examples/family-finance` was written by hand to exercise the workflow; it is not model output.

```bash
npm run pei -- init products/kas --idea "Saya ingin membuat aplikasi manajemen keuangan keluarga."
for stage in discovery prd ux architecture tasks; do
  npm run pei -- import products/kas $stage examples/family-finance/$stage.json
  npm run pei -- approve products/kas $stage --by "Your name"
done
npm run pei -- evidence products/kas examples/family-finance/evidence-TASK-001.json
npm run pei -- review products/kas TASK-001 --by "Your name" --decision accepted --note "Checked the test run"
```

The commit and pull request in the example evidence are placeholders.

## Generate with a model

```bash
npm run pei -- generate products/kas
npm run pei -- generate products/kas prd --feedback "Tambahkan dukungan tabungan bersama"
```

`generate` without a stage picks the next one. The proposal appears in `output/proposals/`; read it, then approve it or generate again with feedback. The idea, the approved sources and your feedback are sent to the configured provider.

## Quality and design

Every proposal is checked before you approve it.

- **Automatic review** lists vague criteria, targets without numbers, missing states, oversized tasks and similar problems. It never blocks approval. One rule does reject a proposal: a declared color pair that people cannot read (WCAG AA).
- **AI review** scores the document on a few dimensions. It is a second opinion about one revision, and it also works by pasting a prompt into another AI chat.
- **Design references** for similar products are added to the UX prompt. They come from the catalog in `apps/cli/catalog`, matched on the English `designKeywords` of the discovery.
- **Screen sketches** under UI/UX show each screen in the chosen palette. With `STITCH_API_KEY`, an approved screen can be drawn by Google Stitch. That sends its specification to Google and uses your Stitch quota. The picture and HTML are saved in `screens/`.

```bash
npm run pei -- quality products/kas prd
npm run pei -- critique products/kas prd
```

## Output

`product.json` is the source of truth. Files in `output/` are rebuilt after every command, so edits to them are lost.

| File | Use |
|---|---|
| `1-discovery.md` to `4-architecture.md` | Approved documents |
| `3-ui-builder-prompt.md` | Prompt for a UI builder such as Google Stitch |
| `DESIGN.md` | Design system for UI builders and coding agents |
| `AGENTS.md` | Working rules for coding agents; copy it with `DESIGN.md` and `tasks/` into the target repository |
| `tasks/TASK-###.md` | Bounded brief for one coding agent or engineer |
| `github-issues.json` | Issue titles, bodies, labels and dependencies |
| `traceability.md` | Requirement to design, task, commit and pull request |
| `proposals/` | Revisions waiting for approval |

## Evidence and review

A builder submits a JSON report like `examples/family-finance/evidence-TASK-001.json`.

- An automated pass needs the command and exit code 0. A manual pass needs a reference.
- Someone other than the submitter must review it.
- A task is accepted only when every criterion has passed. A requirement is verified only when every task delivering its criteria is accepted.

## GitHub

Connect a repository in the workspace under Pengerjaan, or run:

```bash
npm run pei -- connect products/kas owner/repository
npm run pei -- issues products/kas            # preview
npm run pei -- issues products/kas --confirm  # publish
npm run pei -- check products/kas TASK-001
```

Use a fine-grained token limited to that repository: Issues read and write; Contents, Pull requests, Checks and Commit statuses read-only.

- Each task gets one issue. Syncing again updates changed tasks and closes accepted ones. Issues in a public repository are visible to everyone.
- Once connected, a task is accepted only if the commit exists there, the named pull request contains it, and CI has neither failed nor is still running. A commit without CI is allowed but shown to the reviewer.

## Change a requirement

1. Propose a new PRD revision with `generate --feedback` or `import`.
2. Run `impact` to see which screens, design items and tasks depend on the change.
3. Approve the PRD. Later stages become out of date.
4. For each later stage, run `generate` to update it, or `rebase` if its content still holds, then approve it.

Evidence stays valid for tasks whose contract did not change. Other tasks need new evidence.

## Current limits

- One person on one computer. There is no login, database or shared access.
- Names are self-declared, so separation between builder and reviewer relies on honest use.
- CI is checked per commit. Reported commands for individual criteria are not rerun.
- Agents are not started by the tool. Copy the task brief to them.
- Competitors come from the model without web research and are marked as unverified.
