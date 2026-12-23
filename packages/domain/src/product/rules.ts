import type {
  Architecture,
  Discovery,
  Prd,
  ProductStage,
  ProductStageContent,
  TaskPlan,
  Ux,
} from "@pei/contracts";

import { checkContrast, MINIMUM_CONTRAST } from "./contrast.js";
import { stageItems, type ProductIssue } from "./model.js";

export type ApprovedSources = Partial<ProductStageContent>;

function report(issues: ProductIssue[], path: string, message: string): void {
  issues.push({ path, message });
}

function checkUnique(
  issues: ProductIssue[],
  path: string,
  values: readonly string[],
): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) report(issues, path, `${value} is used twice.`);
    seen.add(value);
  }
}

function checkRefs(
  issues: ProductIssue[],
  path: string,
  refs: readonly string[],
  known: ReadonlySet<string>,
): void {
  for (const ref of refs) {
    if (!known.has(ref)) report(issues, path, `${ref} does not exist.`);
  }
}

/** Returns one cycle as a list of IDs, or undefined for an acyclic graph. */
export function findCycle(
  graph: ReadonlyMap<string, readonly string[]>,
): string[] | undefined {
  const done = new Set<string>();
  const visit = (node: string, trail: string[]): string[] | undefined => {
    const start = trail.indexOf(node);
    if (start >= 0) return [...trail.slice(start), node];
    if (done.has(node)) return undefined;
    for (const next of graph.get(node) ?? []) {
      const cycle = visit(next, [...trail, node]);
      if (cycle) return cycle;
    }
    done.add(node);
    return undefined;
  };
  for (const node of graph.keys()) {
    const cycle = visit(node, []);
    if (cycle) return cycle;
  }
  return undefined;
}

function checkPrd(issues: ProductIssue[], prd: Prd, discovery: Discovery) {
  const users = new Set(discovery.targetUsers.map((user) => user.id));
  const stories = new Set(prd.userStories.map((story) => story.id));
  for (const story of prd.userStories) {
    checkRefs(issues, `/userStories/${story.id}`, [story.userId], users);
  }
  for (const requirement of prd.requirements) {
    const path = `/requirements/${requirement.id}`;
    checkRefs(issues, path, requirement.userStoryIds, stories);
    const prefix = `AC-${requirement.id.slice(4)}-`;
    for (const criterion of requirement.acceptanceCriteria) {
      if (!criterion.id.startsWith(prefix)) {
        report(issues, path, `${criterion.id} must start with ${prefix}`);
      }
    }
    checkUnique(
      issues,
      path,
      requirement.acceptanceCriteria.map((criterion) => criterion.id),
    );
  }
  const used = new Set(prd.requirements.flatMap((item) => item.userStoryIds));
  for (const story of stories) {
    if (!used.has(story)) {
      report(
        issues,
        `/userStories/${story}`,
        "No requirement satisfies this user story.",
      );
    }
  }
  if (!prd.requirements.some((item) => item.priority === "must")) {
    report(issues, "/requirements", "At least one requirement must be a must.");
  }
  if (
    !prd.requirements.some((item) =>
      ["non_functional", "security"].includes(item.type),
    )
  ) {
    report(
      issues,
      "/requirements",
      "At least one non_functional or security requirement is needed.",
    );
  }
}

function checkUx(issues: ProductIssue[], ux: Ux, prd: Prd) {
  const screens = new Set(ux.screens.map((screen) => screen.id));
  checkUnique(
    issues,
    "/screens",
    ux.screens.map((screen) => screen.route),
  );
  const parents = new Map<string, string[]>();
  for (const screen of ux.screens) {
    const parent = screen.parentScreenId ? [screen.parentScreenId] : [];
    checkRefs(issues, `/screens/${screen.id}`, parent, screens);
    parents.set(screen.id, parent);
  }
  const cycle = findCycle(parents);
  if (cycle) report(issues, "/screens", `Sitemap loop: ${cycle.join(" > ")}.`);
  for (const flow of ux.flows) {
    checkRefs(
      issues,
      `/flows/${flow.id}`,
      flow.steps.map((step) => step.screenId),
      screens,
    );
  }
  checkUnique(
    issues,
    "/designSystem/colors",
    ux.designSystem.colors.map((color) => color.token),
  );
  for (const pair of checkContrast(ux.designSystem)) {
    if (pair.passes) continue;
    report(
      issues,
      "/designSystem/contrastPairs",
      pair.ratio === undefined
        ? `${pair.foreground} or ${pair.background} is not a color token.`
        : `${pair.foreground} on ${pair.background} has contrast ${pair.ratio.toFixed(2)}:1; ${pair.use} needs ${MINIMUM_CONTRAST[pair.use]}:1.`,
    );
  }
  const shown = new Set(ux.screens.flatMap((screen) => screen.requirementIds));
  for (const requirement of prd.requirements) {
    if (
      requirement.type === "functional" &&
      requirement.priority === "must" &&
      !shown.has(requirement.id)
    ) {
      report(issues, "/screens", `No screen supports ${requirement.id}.`);
    }
  }
}

function checkArchitecture(
  issues: ProductIssue[],
  architecture: Architecture,
  prd: Prd,
) {
  checkUnique(
    issues,
    "/endpoints",
    architecture.endpoints.map((item) => `${item.method} ${item.path}`),
  );
  const covered = new Set(
    stageItems("architecture", architecture).flatMap((item) => item.refs),
  );
  for (const requirement of prd.requirements) {
    if (requirement.priority !== "could" && !covered.has(requirement.id)) {
      report(issues, "/", `Nothing in the design supports ${requirement.id}.`);
    }
  }
}

function checkTasks(
  issues: ProductIssue[],
  plan: TaskPlan,
  prd: Prd,
  designIds: ReadonlySet<string>,
) {
  const tasks = new Set(plan.tasks.map((task) => task.id));
  const ownerOf = new Map(
    prd.requirements.flatMap((requirement) =>
      requirement.acceptanceCriteria.map(
        (criterion) => [criterion.id, requirement.id] as const,
      ),
    ),
  );
  for (const task of plan.tasks) {
    const path = `/tasks/${task.id}`;
    checkRefs(issues, path, task.dependsOn, tasks);
    checkRefs(issues, path, task.designRefs, designIds);
    checkRefs(
      issues,
      path,
      task.acceptanceCriterionIds,
      new Set(ownerOf.keys()),
    );
    checkUnique(issues, path, task.acceptanceCriterionIds);
    const owners = new Set(
      task.acceptanceCriterionIds.map((criterion) => ownerOf.get(criterion)),
    );
    for (const owner of owners) {
      if (owner && !task.requirementIds.includes(owner)) {
        report(
          issues,
          path,
          `Uses a criterion of ${owner} without linking it.`,
        );
      }
    }
    for (const requirementId of task.requirementIds) {
      if (!owners.has(requirementId)) {
        report(
          issues,
          path,
          `Links ${requirementId} but none of its criteria.`,
        );
      }
    }
  }
  const cycle = findCycle(
    new Map(plan.tasks.map((task) => [task.id, task.dependsOn])),
  );
  if (cycle) {
    report(issues, "/tasks", `Dependency loop: ${cycle.join(" > ")}.`);
  }
  const planned = new Set(
    plan.tasks.flatMap((task) => task.acceptanceCriterionIds),
  );
  for (const requirement of prd.requirements) {
    if (requirement.priority === "could") continue;
    for (const criterion of requirement.acceptanceCriteria) {
      if (!planned.has(criterion.id)) {
        report(issues, "/tasks", `No task delivers ${criterion.id}.`);
      }
    }
  }
}

/** Cross-reference and coverage rules a schema alone cannot express. */
export function checkStage(
  stage: ProductStage,
  content: ProductStageContent[ProductStage],
  sources: ApprovedSources,
): ProductIssue[] {
  const issues: ProductIssue[] = [];
  const items = stageItems(stage, content);
  checkUnique(
    issues,
    "/",
    items.map((item) => item.id),
  );
  const { discovery, prd, ux, architecture } = sources;

  if (stage === "prd" && discovery) checkPrd(issues, content as Prd, discovery);
  if (stage === "discovery" || stage === "prd" || !prd) return issues;

  const requirements = new Set(prd.requirements.map((item) => item.id));
  for (const item of items) {
    checkRefs(
      issues,
      `/${item.id}`,
      item.refs.filter((ref) => ref.startsWith("REQ-")),
      requirements,
    );
  }
  if (stage === "ux") checkUx(issues, content as Ux, prd);
  if (stage === "architecture") {
    checkArchitecture(issues, content as Architecture, prd);
  }
  if (stage === "tasks" && ux && architecture) {
    const designIds = new Set(
      [
        ...stageItems("ux", ux),
        ...stageItems("architecture", architecture),
      ].map((item) => item.id),
    );
    checkTasks(issues, content as TaskPlan, prd, designIds);
  }
  return issues;
}
