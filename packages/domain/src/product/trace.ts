import type { ProductStage, ProductState, Requirement } from "@pei/contracts";

import { taskProgress, type TaskProgress } from "./lifecycle.js";
import {
  approvedRevision,
  findRevision,
  hashContent,
  isStale,
  latestRevision,
  PRODUCT_STAGES,
  stageItems,
  STAGE_SOURCES,
} from "./model.js";

export type StageStatus =
  "missing" | "awaiting_approval" | "approved" | "out_of_date";

export function stageStatus(
  state: ProductState,
  stage: ProductStage,
): StageStatus {
  const latest = latestRevision(state, stage);
  if (!latest) return "missing";
  if (isStale(state, latest)) return "out_of_date";
  return latest.approval ? "approved" : "awaiting_approval";
}

export type RequirementStatus =
  "unplanned" | "planned" | "in_progress" | "verified";

export interface RequirementTrace {
  requirement: Requirement;
  status: RequirementStatus;
  designIds: string[];
  tasks: TaskProgress[];
  commits: string[];
  pullRequests: string[];
}

/** Requirement-to-commit view, computed from approved baselines only. */
export function traceRequirements(state: ProductState): RequirementTrace[] {
  const prd = approvedRevision(state, "prd")?.content;
  if (!prd) return [];
  const design = (["ux", "architecture"] as const).flatMap((stage) => {
    const revision = approvedRevision(state, stage);
    return revision ? stageItems(stage, revision.content) : [];
  });
  const progress = taskProgress(state);

  return prd.requirements.map((requirement) => {
    const tasks = progress.filter((entry) =>
      entry.task.requirementIds.includes(requirement.id),
    );
    const evidence = tasks.flatMap((entry) =>
      entry.evidence ? [entry.evidence.input] : [],
    );
    const verified = requirement.acceptanceCriteria.every((criterion) => {
      const delivering = tasks.filter((entry) =>
        entry.task.acceptanceCriterionIds.includes(criterion.id),
      );
      return (
        delivering.length > 0 &&
        delivering.every((entry) => entry.status === "accepted")
      );
    });
    return {
      requirement,
      status:
        tasks.length === 0
          ? "unplanned"
          : verified
            ? "verified"
            : evidence.length > 0
              ? "in_progress"
              : "planned",
      designIds: design
        .filter((item) => item.refs.includes(requirement.id))
        .map((item) => item.id),
      tasks,
      commits: [...new Set(evidence.map((entry) => entry.commitSha))],
      pullRequests: [
        ...new Set(
          evidence.flatMap((entry) =>
            entry.pullRequestUrl ? [entry.pullRequestUrl] : [],
          ),
        ),
      ],
    };
  });
}

export interface StageImpact {
  stage: ProductStage;
  /** Upstream items added, removed or changed since this stage was approved. */
  changes: string[];
  /** Items of this stage that refer to a changed upstream item. */
  affected: string[];
}

/**
 * Compares the upstream revisions each approved stage was built from with the
 * latest ones, including proposals that are not approved yet.
 */
export function analyzeImpact(state: ProductState): StageImpact[] {
  return PRODUCT_STAGES.flatMap((stage) => {
    const approved = approvedRevision(state, stage);
    if (!approved) return [];
    const changes = STAGE_SOURCES[stage].flatMap((source) => {
      const pinned = approved.sources.find((entry) => entry.stage === source);
      const before = findRevision(
        state,
        source,
        (revision) => revision.revision === pinned?.revision,
      );
      const after = latestRevision(state, source);
      if (!before || !after) return [];
      const hashes = (content: typeof before.content) =>
        new Map(
          stageItems(source, content).map((item) => [
            item.id,
            hashContent(item.value),
          ]),
        );
      const old = hashes(before.content);
      const current = hashes(after.content);
      return [...new Set([...old.keys(), ...current.keys()])].filter(
        (itemId) => old.get(itemId) !== current.get(itemId),
      );
    });
    if (changes.length === 0) return [];
    return [
      {
        stage,
        changes,
        affected: stageItems(stage, approved.content)
          .filter((item) => item.refs.some((ref) => changes.includes(ref)))
          .map((item) => item.id),
      },
    ];
  });
}

/** What a human or builder should do next, in order. */
export function nextActions(state: ProductState): string[] {
  for (const stage of PRODUCT_STAGES) {
    const status = stageStatus(state, stage);
    if (status === "missing") return [`Generate ${stage}`];
    if (status === "awaiting_approval") return [`Review and approve ${stage}`];
    if (status === "out_of_date") return [`Regenerate or rebase ${stage}`];
  }
  const actions = taskProgress(state).flatMap(({ task, status }) =>
    status === "ready"
      ? [`Build ${task.id}: ${task.title}`]
      : status === "in_review"
        ? [`Review ${task.id}: ${task.title}`]
        : status === "rejected"
          ? [`Rework ${task.id}: ${task.title}`]
          : [],
  );
  return actions.length > 0 ? actions : ["All planned tasks are accepted"];
}
