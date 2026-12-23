import type {
  Architecture,
  Discovery,
  Prd,
  ProductStage,
  ProductStageContent,
  ProductState,
  TaskPlan,
  Ux,
} from "@pei/contracts";

import { approvedRevision, latestRevision } from "./model.js";

export type QualitySeverity = "major" | "minor";
export type QualityCode =
  | "assumptions_missing"
  | "questions_missing"
  | "keywords_missing"
  | "criterion_vague"
  | "criterion_single"
  | "metric_unmeasurable"
  | "priorities_flat"
  | "security_missing"
  | "contrast_undeclared"
  | "text_too_small"
  | "design_incomplete"
  | "states_missing"
  | "screen_crowded"
  | "security_uncovered"
  | "write_access_unclear"
  | "task_too_large"
  | "tests_thin"
  | "plan_sequential";

/** A deterministic finding. It informs the approver and never blocks. */
export interface QualityFinding {
  code: QualityCode;
  severity: QualitySeverity;
  /** The item or field concerned. */
  subject: string;
  detail?: string;
}

// Words that cannot fail a test on their own, in Indonesian and English.
const VAGUE =
  /\b(cepat|mudah|intuitif|menarik|ramah pengguna|modern|optimal|andal|responsif|fast|quick(?:ly)?|easy|easily|intuitive|user[- ]friendly|seamless|robust|nice|optimi[sz]ed|reliable)\b/i;
const MEASURE = /\d|%/;

type Add = (
  code: QualityCode,
  severity: QualitySeverity,
  subject: string,
  detail?: string,
) => void;

function reviewDiscovery(value: Discovery, add: Add) {
  if (value.assumptions.length === 0) {
    add("assumptions_missing", "major", "assumptions");
  }
  if (value.openQuestions.length === 0) {
    add("questions_missing", "minor", "openQuestions");
  }
  if (!value.designKeywords) add("keywords_missing", "minor", "designKeywords");
}

function reviewPrd(value: Prd, add: Add) {
  for (const requirement of value.requirements) {
    for (const criterion of requirement.acceptanceCriteria) {
      const vague = VAGUE.exec(criterion.statement);
      if (vague && !MEASURE.test(criterion.statement)) {
        add("criterion_vague", "major", criterion.id, vague[0]);
      }
    }
    if (
      requirement.priority === "must" &&
      requirement.acceptanceCriteria.length === 1
    ) {
      add("criterion_single", "minor", requirement.id);
    }
  }
  for (const item of value.successMetrics) {
    if (!MEASURE.test(item.target)) {
      add("metric_unmeasurable", "major", item.metric);
    }
  }
  if (
    value.requirements.length >= 5 &&
    value.requirements.every((item) => item.priority === "must")
  ) {
    add("priorities_flat", "major", "requirements");
  }
  if (!value.requirements.some((item) => item.type === "security")) {
    add("security_missing", "major", "requirements");
  }
}

function reviewUx(value: Ux, add: Add) {
  const system = value.designSystem;
  if (!system.contrastPairs) add("contrast_undeclared", "major", "colors");
  for (const role of system.typography) {
    const size = /(\d+(?:\.\d+)?)\s*(?:px|\/|$|,)/.exec(role.specification);
    if (size && Number(size[1]) < 12) {
      add("text_too_small", "major", role.role, `${size[1]} px`);
    }
  }
  for (const field of [
    "direction",
    "shape",
    "elevation",
    "motion",
    "responsive",
    "avoid",
  ] as const) {
    if (!system[field]) add("design_incomplete", "minor", field);
  }
  for (const screen of value.screens) {
    if (screen.states.length < 2) add("states_missing", "minor", screen.id);
    if (screen.regions.length > 7) {
      add("screen_crowded", "minor", screen.id, String(screen.regions.length));
    }
  }
}

function reviewArchitecture(
  value: Architecture,
  prd: Prd | undefined,
  add: Add,
) {
  const secured = new Set(
    value.security.flatMap((item) => item.requirementIds),
  );
  for (const requirement of prd?.requirements ?? []) {
    if (requirement.type === "security" && !secured.has(requirement.id)) {
      add("security_uncovered", "major", requirement.id);
    }
  }
  for (const endpoint of value.endpoints) {
    if (
      endpoint.method !== "GET" &&
      /^(public|publik|siapa saja|semua orang|anyone|none|-)\b/i.test(
        endpoint.access,
      )
    ) {
      add(
        "write_access_unclear",
        "major",
        endpoint.id,
        `${endpoint.method} ${endpoint.path}`,
      );
    }
  }
}

function reviewTasks(value: TaskPlan, add: Add) {
  for (const task of value.tasks) {
    if (task.acceptanceCriterionIds.length > 6 || task.scopeIn.length > 8) {
      add("task_too_large", "major", task.id);
    }
    if (
      ["high", "critical"].includes(task.risk) &&
      task.testPlan.length < 2 &&
      task.type !== "test"
    ) {
      add("tests_thin", "minor", task.id);
    }
  }
  const roots = value.tasks.filter((task) => task.dependsOn.length === 0);
  const waves = new Map<string, number>();
  const wave = (id: string): number => {
    const known = waves.get(id);
    if (known) return known;
    const task = value.tasks.find((entry) => entry.id === id);
    const result = 1 + Math.max(0, ...(task?.dependsOn ?? []).map(wave));
    waves.set(id, result);
    return result;
  };
  const depth = Math.max(...value.tasks.map((task) => wave(task.id)));
  if (
    value.tasks.length >= 5 &&
    roots.length === 1 &&
    depth === value.tasks.length
  ) {
    add("plan_sequential", "minor", "tasks");
  }
}

/** Reviews the newest revision of a stage, approved or not. */
export function reviewQuality(
  state: ProductState,
  stage: ProductStage,
): QualityFinding[] {
  const revision = latestRevision(state, stage);
  if (!revision) return [];
  const findings: QualityFinding[] = [];
  const add: Add = (code, severity, subject, detail) =>
    findings.push({ code, severity, subject, ...(detail ? { detail } : {}) });
  const content = revision.content as ProductStageContent[ProductStage];
  if (stage === "discovery") reviewDiscovery(content as Discovery, add);
  if (stage === "prd") reviewPrd(content as Prd, add);
  if (stage === "ux") reviewUx(content as Ux, add);
  if (stage === "architecture") {
    reviewArchitecture(
      content as Architecture,
      approvedRevision(state, "prd")?.content,
      add,
    );
  }
  if (stage === "tasks") reviewTasks(content as TaskPlan, add);
  return findings.sort((left, right) =>
    left.severity === right.severity ? 0 : left.severity === "major" ? -1 : 1,
  );
}
