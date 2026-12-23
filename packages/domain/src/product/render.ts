import type {
  Architecture,
  ArtifactRevision,
  Discovery,
  Prd,
  ProductStage,
  ProductState,
  ProductTask,
  TaskPlan,
  Ux,
} from "@pei/contracts";

import { checkContrast } from "./contrast.js";
import { taskContractHash } from "./lifecycle.js";
import {
  approvedRevision,
  hashContent,
  isStale,
  latestRevision,
  PRODUCT_STAGES,
  stageItems,
  type StageItem,
} from "./model.js";
import { traceRequirements } from "./trace.js";

// Generated text is untrusted: keep it on one line, inside its table cell, and
// unable to notify GitHub users or inject HTML when pasted into an issue.
function inline(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .trim()
    .replace(/</g, "&lt;")
    .replace(/\|/g, "\\|")
    .replace(/@(?=[A-Za-z0-9])/g, "@\u200b");
}

const bullets = (values: readonly string[]) =>
  values.map((value) => `- ${inline(value)}`).join("\n");

function table(
  headings: readonly string[],
  rows: readonly (readonly string[])[],
): string {
  if (rows.length === 0) return "_None._";
  const line = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
  return [
    line(headings),
    line(headings.map(() => "---")),
    ...rows.map((row) => line(row.map((cell) => inline(cell) || "–"))),
  ].join("\n");
}

const section = (title: string, body: string, level = 2) =>
  `${"#".repeat(level)} ${inline(title)}\n\n${body}\n`;

function renderDiscovery(value: Discovery): string {
  return [
    section("Summary", inline(value.summary)),
    section("Problem", inline(value.problem)),
    section(
      "Target users",
      table(
        ["ID", "User", "Description", "Needs"],
        value.targetUsers.map((user) => [
          user.id,
          user.name,
          user.description,
          user.needs.join("; "),
        ]),
      ),
    ),
    section(
      "Competitors",
      "> Not checked against live sources. Verify before relying on it.\n\n" +
        table(
          ["Name", "Strengths", "Gaps"],
          value.competitors.map((item) => [
            item.name,
            item.strengths.join("; "),
            item.gaps.join("; "),
          ]),
        ),
    ),
    section("Opportunities", bullets(value.opportunities)),
    section(
      "Assumptions",
      table(
        ["ID", "Assumption", "Risk if wrong"],
        value.assumptions.map((item) => [
          item.id,
          item.statement,
          item.riskIfWrong,
        ]),
      ),
    ),
    section(
      "Open questions",
      table(
        ["ID", "Question", "Why it matters"],
        value.openQuestions.map((item) => [
          item.id,
          item.question,
          item.whyItMatters,
        ]),
      ),
    ),
  ].join("\n");
}

function renderPrd(value: Prd): string {
  return [
    section("Overview", inline(value.overview)),
    section("Goals", bullets(value.goals)),
    section("Non-goals", bullets(value.nonGoals)),
    section(
      "Success metrics",
      table(
        ["Metric", "Target"],
        value.successMetrics.map((item) => [item.metric, item.target]),
      ),
    ),
    section(
      "User stories",
      table(
        ["ID", "User", "Wants", "Benefit"],
        value.userStories.map((story) => [
          story.id,
          story.userId,
          story.want,
          story.benefit,
        ]),
      ),
    ),
    section(
      "Requirements",
      value.requirements
        .map((item) =>
          section(
            `${item.id} ${item.title}`,
            [
              inline(item.statement),
              bullets([
                `Type: ${item.type}`,
                `Priority: ${item.priority}`,
                `User stories: ${item.userStoryIds.join(", ") || "none"}`,
                `Rationale: ${item.rationale}`,
              ]),
              table(
                ["ID", "Acceptance criterion", "Verification"],
                item.acceptanceCriteria.map((criterion) => [
                  criterion.id,
                  criterion.statement,
                  criterion.verification,
                ]),
              ),
            ].join("\n\n"),
            3,
          ),
        )
        .join("\n"),
    ),
  ].join("\n");
}

function renderSitemap(ux: Ux, parent?: string, depth = 0): string {
  return ux.screens
    .filter((screen) => screen.parentScreenId === parent)
    .map(
      (screen) =>
        `${"  ".repeat(depth)}- ${screen.id} ${inline(screen.name)} (\`${screen.route}\`)\n` +
        renderSitemap(ux, screen.id, depth + 1),
    )
    .join("");
}

const renderScreen = (screen: Ux["screens"][number]) =>
  [
    inline(screen.purpose),
    `Route: \`${screen.route}\`. Requirements: ${screen.requirementIds.join(", ")}.`,
    screen.regions
      .map(
        (region, index) =>
          `${index + 1}. **${inline(region.name)}**\n` +
          region.contents.map((item) => `   - ${inline(item)}`).join("\n"),
      )
      .join("\n"),
    table(
      ["State", "Behavior"],
      screen.states.map((item) => [item.name, item.behavior]),
    ),
  ].join("\n\n");

const renderDesignSystem = (system: Ux["designSystem"]) =>
  [
    ...(system.direction ? [inline(system.direction)] : []),
    bullets(system.principles),
    table(
      ["Color", "Value", "Usage"],
      system.colors.map((item) => [item.token, item.value, item.usage]),
    ),
    table(
      ["Text role", "Specification"],
      system.typography.map((item) => [item.role, item.specification]),
    ),
    ...(system.contrastPairs
      ? [
          table(
            ["Foreground", "Background", "Use", "Contrast"],
            checkContrast(system).map((pair) => [
              pair.foreground,
              pair.background,
              pair.use.replace("_", " "),
              pair.ratio ? `${pair.ratio.toFixed(2)}:1` : "unknown token",
            ]),
          ),
        ]
      : []),
    bullets(
      (
        [
          ["Spacing", system.spacing],
          ["Shape", system.shape],
          ["Elevation", system.elevation],
          ["Motion", system.motion],
          ["Responsive", system.responsive],
        ] as const
      ).flatMap(([label, value]) => (value ? [`${label}: ${value}`] : [])),
    ),
    table(
      ["Component", "Behavior"],
      system.components.map((item) => [item.name, item.behavior]),
    ),
    ...(system.avoid ? [`Avoid:\n\n${bullets(system.avoid)}`] : []),
  ].join("\n\n");

function renderUx(value: Ux): string {
  return [
    section("Sitemap", renderSitemap(value).trimEnd()),
    section(
      "User flows",
      value.flows
        .map((flow) =>
          section(
            `${flow.id} ${flow.name}`,
            table(
              ["Step", "Screen", "Action", "Outcome"],
              flow.steps.map((step, index) => [
                String(index + 1),
                step.screenId,
                step.action,
                step.outcome,
              ]),
            ),
            3,
          ),
        )
        .join("\n"),
    ),
    section("Design system", renderDesignSystem(value.designSystem)),
    section(
      "Screens",
      value.screens
        .map((screen) =>
          section(`${screen.id} ${screen.name}`, renderScreen(screen), 3),
        )
        .join("\n"),
    ),
  ].join("\n");
}

/** Prompt for a UI builder such as Google Stitch. */
function renderUiBuilderPrompt(name: string, ux: Ux): string {
  return [
    `Design the user interface of "${inline(name)}". Create one frame per screen below, and use the same design system on all of them. Do not add features that are not listed.\n`,
    section("Design system", renderDesignSystem(ux.designSystem)),
    ...ux.screens.map((screen) => section(screen.name, renderScreen(screen))),
  ].join("\n");
}

/** One self-contained prompt per screen, pinned to what it was made from. */
export function designScreens(state: ProductState) {
  const ux = approvedRevision(state, "ux")?.content;
  const name =
    approvedRevision(state, "discovery")?.content.productName ?? "Product";
  return (ux?.screens ?? []).map((screen) => ({
    screenId: screen.id,
    name: screen.name,
    designHash: hashContent({ screen, designSystem: ux!.designSystem }),
    prompt: renderUiBuilderPrompt(name, { ...ux!, screens: [screen] }),
  }));
}

/** Entry point for coding agents working in the target repository. */
function renderAgentGuide(name: string, tasks: readonly IssueDraft[]): string {
  return [
    `# ${inline(name)}: instructions for coding agents\n`,
    section(
      "Before you start",
      [
        "- Work on one task file from `tasks/` at a time. It holds the scope, criteria and design context.",
        "- Start a task only when every task it depends on is accepted.",
        "- For any interface, follow `DESIGN.md`. Do not add colors, fonts or features that are not listed.",
        "- If a task contradicts a document, stop and ask. Do not choose silently.",
      ].join("\n"),
    ),
    section(
      "When you finish",
      [
        "- Put the task ID in the commit message and pull request.",
        "- Report the exact test command and exit code for each automated criterion.",
        "- Someone else reviews the result. Do not mark your own task accepted.",
      ].join("\n"),
    ),
    section(
      "Tasks",
      table(
        ["Task", "Depends on"],
        tasks.map((task) => [task.title, task.dependsOn.join(", ")]),
      ),
    ),
  ].join("\n");
}

function renderArchitecture(value: Architecture): string {
  return [
    section("Overview", inline(value.overview)),
    section(
      "Components",
      table(
        ["ID", "Name", "Layer", "Responsibility", "Technology", "Requirements"],
        value.components.map((item) => [
          item.id,
          item.name,
          item.layer,
          item.responsibility,
          item.technology,
          item.requirementIds.join(", "),
        ]),
      ),
    ),
    section(
      "Data model",
      value.entities
        .map((entity) =>
          section(
            `${entity.id} ${entity.name}`,
            table(
              ["Field", "Type", "Required", "Notes"],
              entity.fields.map((field) => [
                field.name,
                field.type,
                field.required ? "yes" : "no",
                field.notes ?? "",
              ]),
            ),
            3,
          ),
        )
        .join("\n") || "_None._",
    ),
    section(
      "API",
      table(
        ["ID", "Endpoint", "Summary", "Access", "Requirements"],
        value.endpoints.map((item) => [
          item.id,
          `${item.method} ${item.path}`,
          item.summary,
          item.access,
          item.requirementIds.join(", "),
        ]),
      ),
    ),
    section(
      "Security",
      table(
        ["ID", "Threat", "Control", "Requirements"],
        value.security.map((item) => [
          item.id,
          item.threat,
          item.control,
          item.requirementIds.join(", "),
        ]),
      ),
    ),
    section(
      "Decisions",
      table(
        ["ID", "Decision", "Choice", "Alternatives", "Consequences"],
        value.decisions.map((item) => [
          item.id,
          item.title,
          item.choice,
          item.alternatives.join("; "),
          item.consequences,
        ]),
      ),
    ),
    section(
      "Infrastructure",
      table(
        ["Name", "Purpose"],
        value.infrastructure.map((item) => [item.name, item.purpose]),
      ),
    ),
  ].join("\n");
}

/** Bounded brief for a coding agent: only the context this task refers to. */
function renderTask(
  task: ProductTask,
  prd: Prd,
  design: readonly StageItem[],
): string {
  const requirements = prd.requirements.filter((item) =>
    task.requirementIds.includes(item.id),
  );
  return [
    section("Objective", inline(task.objective)),
    section(
      "Details",
      bullets([
        `Type: ${task.type}`,
        `Priority: ${task.priority}`,
        `Risk: ${task.risk}`,
        `Depends on: ${task.dependsOn.join(", ") || "nothing"}`,
        `Contract: ${taskContractHash(task, prd)}`,
      ]),
    ),
    section("In scope", bullets(task.scopeIn)),
    section("Out of scope", bullets(task.scopeOut)),
    section(
      "Requirements",
      bullets(requirements.map((item) => `${item.id}: ${item.statement}`)),
    ),
    section(
      "Acceptance criteria",
      requirements
        .flatMap((item) => item.acceptanceCriteria)
        .filter((item) => task.acceptanceCriterionIds.includes(item.id))
        .map(
          (item) =>
            `- [ ] ${item.id} (${item.verification}): ${inline(item.statement)}`,
        )
        .join("\n"),
    ),
    section(
      "Implementation plan",
      task.implementationPlan
        .map((step, index) => `${index + 1}. ${inline(step)}`)
        .join("\n"),
    ),
    section("Test plan", bullets(task.testPlan)),
    section("Deliverables", bullets(task.deliverables)),
    section(
      "Design context",
      design
        .filter((item) => task.designRefs.includes(item.id))
        .map((item) => {
          // Escaping "<" and "@" keeps the JSON valid and inert in Markdown.
          const json = JSON.stringify(item.value, null, 2)
            .replace(/</g, "\\u003c")
            .replace(/@/g, "\\u0040")
            .replace(/`/g, "\\u0060");
          return `### ${item.id}\n\n\`\`\`json\n${json}\n\`\`\``;
        })
        .join("\n\n") || "_None._",
    ),
    section(
      "Reporting",
      [
        `- Reference \`${task.id}\` in the commit message and pull request.`,
        "- For each automated criterion, report the exact test command and its exit code.",
        "- For each manual criterion, link the evidence.",
        "- Another person or agent reviews the result. Do not mark this task accepted yourself.",
      ].join("\n"),
    ),
  ].join("\n");
}

function renderTraceability(state: ProductState): string {
  return table(
    ["Requirement", "Priority", "Status", "Design", "Tasks", "Commits", "PRs"],
    traceRequirements(state).map((entry) => [
      `${entry.requirement.id} ${entry.requirement.title}`,
      entry.requirement.priority,
      entry.status,
      entry.designIds.join(", "),
      entry.tasks
        .map(({ task, status }) => `${task.id} (${status})`)
        .join(", "),
      entry.commits.map((commit) => commit.slice(0, 12)).join(", "),
      entry.pullRequests.join(", "),
    ]),
  );
}

export interface IssueDraft {
  key: string;
  title: string;
  labels: string[];
  dependsOn: string[];
  /** Changes whenever the delivered contract changes. */
  contract: string;
  body: string;
}

/** Issue-ready briefs for every task in the approved plan. */
export function draftIssues(state: ProductState): IssueDraft[] {
  const prd = approvedRevision(state, "prd");
  const ux = approvedRevision(state, "ux");
  const architecture = approvedRevision(state, "architecture");
  const tasks = approvedRevision(state, "tasks");
  if (!prd || !ux || !architecture || !tasks) return [];
  const design = [
    ...stageItems("ux", ux.content),
    ...stageItems("architecture", architecture.content),
  ];
  return tasks.content.tasks.map((task) => ({
    key: task.id,
    title: `${task.id}: ${task.title.replace(/\s+/g, " ").trim()}`,
    labels: [`type:${task.type}`, `priority:${task.priority}`],
    dependsOn: task.dependsOn,
    contract: taskContractHash(task, prd.content),
    body: renderTask(task, prd.content, design),
  }));
}

/** Compiles approved revisions into files keyed by relative path. */
export function compileDocuments(state: ProductState): Map<string, string> {
  const files = new Map<string, string>();
  const discovery = approvedRevision(state, "discovery");
  const prd = approvedRevision(state, "prd");
  const ux = approvedRevision(state, "ux");
  const architecture = approvedRevision(state, "architecture");
  const name =
    (discovery ?? latestRevision(state, "discovery"))?.content.productName ??
    "Product";

  const page = (
    stage: ProductStage,
    title: string,
    body: string,
    revision: ArtifactRevision = approvedRevision(state, stage)!,
  ) => {
    const notice = isStale(state, revision)
      ? "\n> **Out of date:** an upstream stage changed after this was written.\n"
      : "";
    return (
      `# ${inline(name)}: ${inline(title)}\n\n` +
      `> Generated from ${stage} revision ${revision.revision} (${revision.contentHash.slice(0, 12)}), ${revision.approval ? `approved by ${inline(revision.approval.approvedBy)}` : "**not approved yet**"}. Edit the product model, not this file.\n` +
      `${notice}\n${body.trimEnd()}\n`
    );
  };

  if (discovery) {
    files.set(
      "1-discovery.md",
      page("discovery", "Discovery", renderDiscovery(discovery.content)),
    );
  }
  if (prd) {
    files.set("2-prd.md", page("prd", "PRD", renderPrd(prd.content)));
    files.set(
      "traceability.md",
      page("prd", "Traceability", renderTraceability(state)),
    );
  }
  if (ux) {
    files.set("3-ux.md", page("ux", "UI/UX", renderUx(ux.content)));
    files.set(
      "3-ui-builder-prompt.md",
      renderUiBuilderPrompt(name, ux.content),
    );
    files.set(
      "DESIGN.md",
      `# ${inline(name)}: design system\n\n${renderDesignSystem(ux.content.designSystem)}\n`,
    );
  }
  if (architecture) {
    files.set(
      "4-architecture.md",
      page(
        "architecture",
        "Architecture",
        renderArchitecture(architecture.content),
      ),
    );
  }
  const issues = draftIssues(state);
  if (issues.length > 0) {
    for (const issue of issues) {
      files.set(
        `tasks/${issue.key}.md`,
        page("tasks", issue.title, issue.body),
      );
    }
    files.set("AGENTS.md", renderAgentGuide(name, issues));
    files.set("github-issues.json", `${JSON.stringify(issues, null, 2)}\n`);
  }

  // Pending proposals are rendered separately so a human can read them first.
  for (const stage of PRODUCT_STAGES) {
    const latest = latestRevision(state, stage);
    if (!latest || latest.approval) continue;
    let body: string;
    if (stage === "discovery")
      body = renderDiscovery(latest.content as Discovery);
    else if (stage === "prd") body = renderPrd(latest.content as Prd);
    else if (stage === "ux") body = renderUx(latest.content as Ux);
    else if (stage === "architecture") {
      body = renderArchitecture(latest.content as Architecture);
    } else {
      if (!prd || !ux || !architecture) continue;
      const design = [
        ...stageItems("ux", ux.content),
        ...stageItems("architecture", architecture.content),
      ];
      body = (latest.content as TaskPlan).tasks
        .map(
          (task) =>
            `# ${task.id} ${inline(task.title)}\n\n${renderTask(task, prd.content, design)}`,
        )
        .join("\n");
    }
    files.set(
      `proposals/${stage}.md`,
      page(stage, `${stage} proposal`, body, latest),
    );
  }
  return files;
}
