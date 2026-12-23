# Product Lifecycle

`npm run pei` takes one product idea from discovery to reviewed implementation tasks. The design is recorded in [ADR-0011](adr/ADR-0011-product-lifecycle.md).

## Stages

| Stage | Built from | Contains |
|---|---|---|
| `discovery` | The idea | Problem, users, competitors, opportunities, assumptions, open questions |
| `prd` | Discovery | Goals, user stories, requirements, acceptance criteria |
| `ux` | PRD | Sitemap, flows, screens, design system |
| `architecture` | PRD, UX | Components, data model, API, security, decisions, infrastructure |
| `tasks` | PRD, UX, architecture | Dependency-ordered tasks linked to criteria and design items |

Each stage must be approved before the next one starts. A stage is rejected if it refers to something that does not exist, leaves a required criterion without a task, or contains a dependency loop.

## Try the example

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

Set `AI_OPENAI_COMPATIBLE_BASE_URL`, `AI_OPENAI_COMPATIBLE_API_KEY` and `PEI_MODEL` in `.env`. Set `AI_OPENAI_COMPATIBLE_TIMEOUT_MS=300000`, because whole documents take longer than chat replies.

```bash
npm run pei -- generate products/kas
npm run pei -- generate products/kas prd --feedback "Tambahkan dukungan tabungan bersama"
```

`generate` without a stage picks the next one. The proposal appears in `output/proposals/`; read it, then approve it or generate again with feedback. The idea, the approved sources and your feedback are sent to the configured provider.

## Output

`product.json` is the source of truth. Files in `output/` are rebuilt after every command, so edits to them are lost.

| File | Use |
|---|---|
| `1-discovery.md` to `4-architecture.md` | Approved documents |
| `3-ui-builder-prompt.md` | Prompt for a UI builder such as Google Stitch |
| `tasks/TASK-###.md` | Bounded brief for one coding agent or engineer |
| `github-issues.json` | Issue titles, bodies, labels and dependencies |
| `traceability.md` | Requirement to design, task, commit and pull request |
| `proposals/` | Revisions waiting for approval |

## Evidence and review

A builder submits a JSON report like `examples/family-finance/evidence-TASK-001.json`.

- An automated pass needs the command and exit code 0. A manual pass needs a reference.
- Someone other than the submitter must review it.
- A task is accepted only when every criterion has passed. A requirement is verified only when every task delivering its criteria is accepted.

## Change a requirement

1. Propose a new PRD revision with `generate --feedback` or `import`.
2. Run `impact` to see which screens, design items and tasks depend on the change.
3. Approve the PRD. Later stages become out of date.
4. For each later stage, run `generate` to update it, or `rebase` if its content still holds, then approve it.

Evidence stays valid for tasks whose contract did not change. Other tasks need new evidence.

## Current limits

- One operator, stored in a local file. There is no database, API or web interface for this yet.
- Names are self-declared, so separation between builder and reviewer relies on honest use.
- Commits, pull requests and test results are recorded as reported. They are not checked against GitHub, and issues are not created automatically.
- Agents are not started by the tool. Hand them the task brief.
- Competitors come from the model without web research and are marked as unverified.
