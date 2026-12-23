import { randomUUID } from "node:crypto";

import {
  ContractValidationError,
  EvidenceCheckSchema,
  GitHubRepositorySchema,
  PRODUCT_LIFECYCLE_VERSION,
  PRODUCT_STAGE_SCHEMAS,
  ProductStateSchema,
  REVIEW_DIMENSIONS,
  ScreenImageSchema,
  StageReviewSchema,
  TaskEvidenceInputSchema,
  parseContract,
  type ArtifactRevision,
  type EvidenceCheck,
  type Prd,
  type ProductStage,
  type ProductStageContent,
  type ProductState,
  type ProductTask,
  type ScreenImage,
  type TaskEvidenceInput,
  type TaskIssue,
} from "@pei/contracts";

import {
  approvedRevision,
  hashContent,
  isStale,
  latestRevision,
  ProductLifecycleError,
  STAGE_SOURCES,
} from "./model.js";
import { checkStage, type ApprovedSources } from "./rules.js";

function parse<T>(operation: () => T, message: string): T {
  try {
    return operation();
  } catch (error) {
    if (!(error instanceof ContractValidationError)) throw error;
    throw new ProductLifecycleError(
      "INVALID_INPUT",
      message,
      error.issues.map((issue) => {
        const split = issue.indexOf(": ");
        return { path: issue.slice(0, split), message: issue.slice(split + 2) };
      }),
    );
  }
}

function parseStage(stage: ProductStage, content: unknown) {
  return parse(
    () => parseContract(PRODUCT_STAGE_SCHEMAS[stage], content),
    `The ${stage} content does not match its contract.`,
  ) as ProductStageContent[ProductStage];
}

function requireActor(value: string): string {
  const actor = value.trim();
  if (!actor || actor.length > 128) {
    throw new ProductLifecycleError(
      "INVALID_INPUT",
      "A name of 1 to 128 characters is required.",
    );
  }
  return actor;
}

export function createProduct(idea: string, now = new Date()): ProductState {
  return parse(
    () =>
      parseContract(ProductStateSchema, {
        schemaVersion: PRODUCT_LIFECYCLE_VERSION,
        productId: randomUUID(),
        idea: idea.trim(),
        createdAt: now.toISOString(),
        issues: [],
        revisions: [],
        evidence: [],
        reviews: [],
      }),
    "The product idea must contain between 1 and 10000 characters.",
  );
}

/**
 * Validates a stored state. Hashes detect accidental edits and corruption;
 * they are not signatures and do not protect against a deliberate rewrite.
 */
export function loadProduct(input: unknown): ProductState {
  const state = parse(
    () => parseContract(ProductStateSchema, input),
    "The stored product state is invalid.",
  );
  const counts = new Map<ProductStage, number>();
  for (const revision of state.revisions) {
    parseStage(revision.stage, revision.content);
    const expected = (counts.get(revision.stage) ?? 0) + 1;
    counts.set(revision.stage, expected);
    if (
      revision.revision !== expected ||
      revision.contentHash !== hashContent(revision.content)
    ) {
      throw new ProductLifecycleError(
        "CONFLICT",
        `Stored ${revision.stage} revision ${revision.revision} was changed outside the lifecycle.`,
      );
    }
  }
  return state;
}

/** Upstream baselines for a stage; throws unless all are approved and fresh. */
export function requireSources(
  state: ProductState,
  stage: ProductStage,
): { revisions: ArtifactRevision[]; contents: ApprovedSources } {
  const revisions = STAGE_SOURCES[stage].map((source) => {
    const revision = approvedRevision(state, source);
    if (!revision) {
      throw new ProductLifecycleError(
        "CONFLICT",
        `The ${source} stage must be approved before ${stage}.`,
      );
    }
    if (isStale(state, revision)) {
      throw new ProductLifecycleError(
        "CONFLICT",
        `The ${source} stage is out of date and must be updated before ${stage}.`,
      );
    }
    return revision;
  });
  return {
    revisions,
    contents: Object.fromEntries(
      revisions.map((revision) => [revision.stage, revision.content]),
    ),
  };
}

/** Adds an unapproved revision after schema and cross-reference checks. */
export function proposeRevision(
  state: ProductState,
  stage: ProductStage,
  input: unknown,
  producedBy: ArtifactRevision["producedBy"],
  now = new Date(),
): ProductState {
  const sources = requireSources(state, stage);
  const content = parseStage(stage, input);
  const issues = checkStage(stage, content, sources.contents);
  if (issues.length > 0) {
    throw new ProductLifecycleError(
      "INVALID_INPUT",
      `The ${stage} content is inconsistent.`,
      issues,
    );
  }
  const revision: ArtifactRevision = {
    stage,
    revision: (latestRevision(state, stage)?.revision ?? 0) + 1,
    contentHash: hashContent(content),
    sources: sources.revisions.map((source) => ({
      stage: source.stage,
      revision: source.revision,
      contentHash: source.contentHash,
    })),
    producedBy,
    createdAt: now.toISOString(),
    content,
  };
  return { ...state, revisions: [...state.revisions, revision] };
}

/**
 * Re-pins unchanged content to the current baselines. It fails when the
 * content no longer satisfies them, and the result still needs approval.
 */
export function rebaseStage(
  state: ProductState,
  stage: ProductStage,
  now = new Date(),
): ProductState {
  const current = approvedRevision(state, stage);
  if (!current) {
    throw new ProductLifecycleError(
      "NOT_FOUND",
      `The ${stage} stage has no approved revision.`,
    );
  }
  if (!isStale(state, current)) {
    throw new ProductLifecycleError(
      "CONFLICT",
      `The ${stage} stage is already up to date.`,
    );
  }
  return proposeRevision(
    state,
    stage,
    current.content,
    current.producedBy,
    now,
  );
}

export function approveStage(
  state: ProductState,
  stage: ProductStage,
  approvedBy: string,
  now = new Date(),
): ProductState {
  const actor = requireActor(approvedBy);
  const latest = latestRevision(state, stage);
  if (!latest) {
    throw new ProductLifecycleError(
      "NOT_FOUND",
      `The ${stage} stage has no revision to approve.`,
    );
  }
  if (latest.approval) {
    throw new ProductLifecycleError(
      "CONFLICT",
      `The latest ${stage} revision is already approved.`,
    );
  }
  requireSources(state, stage);
  if (isStale(state, latest)) {
    throw new ProductLifecycleError(
      "CONFLICT",
      `This ${stage} revision was built from outdated sources.`,
    );
  }
  return {
    ...state,
    revisions: state.revisions.map((revision) =>
      revision.stage === stage && revision.revision === latest.revision
        ? {
            ...revision,
            approval: { approvedBy: actor, approvedAt: now.toISOString() },
          }
        : revision,
    ),
  };
}

/** Stores an advisory review with the revision it is about. */
export function recordReview(
  state: ProductState,
  stage: ProductStage,
  input: unknown,
  reviewedBy: string,
  now = new Date(),
): ProductState {
  const latest = latestRevision(state, stage);
  if (!latest) {
    throw new ProductLifecycleError(
      "NOT_FOUND",
      `The ${stage} stage has no revision to review.`,
    );
  }
  const result = parse(
    () => parseContract(StageReviewSchema, input),
    "The review does not match its contract.",
  );
  const expected: readonly string[] = REVIEW_DIMENSIONS[stage];
  const given = result.dimensions.map((entry) => entry.dimension as string);
  if (
    given.length !== expected.length ||
    expected.some((dimension) => !given.includes(dimension))
  ) {
    throw new ProductLifecycleError(
      "INVALID_INPUT",
      `The review must score exactly: ${expected.join(", ")}.`,
    );
  }
  return {
    ...state,
    revisions: state.revisions.map((revision) =>
      revision.stage === stage && revision.revision === latest.revision
        ? {
            ...revision,
            review: { reviewedBy, reviewedAt: now.toISOString(), result },
          }
        : revision,
    ),
  };
}

export function recordScreenImage(
  state: ProductState,
  image: ScreenImage,
): ProductState {
  const value = parse(
    () => parseContract(ScreenImageSchema, image),
    "The screen image record is invalid.",
  );
  return {
    ...state,
    screenImages: [
      ...(state.screenImages ?? []).filter(
        (entry) => entry.screenId !== value.screenId,
      ),
      value,
    ],
  };
}

/** Identifies exactly what a builder was asked to deliver. */
export function taskContractHash(task: ProductTask, prd: Prd): string {
  return hashContent({
    task,
    requirements: prd.requirements
      .filter((requirement) => task.requirementIds.includes(requirement.id))
      .map(({ id, statement, acceptanceCriteria }) => ({
        id,
        statement,
        acceptanceCriteria: acceptanceCriteria.filter((criterion) =>
          task.acceptanceCriterionIds.includes(criterion.id),
        ),
      })),
  });
}

export type TaskStatus =
  "blocked" | "ready" | "in_review" | "accepted" | "rejected";

export interface TaskProgress {
  task: ProductTask;
  status: TaskStatus;
  evidence?: ProductState["evidence"][number];
  /** Evidence exists, but for an older version of this task contract. */
  evidenceOutdated: boolean;
}

/** Task status is always derived from evidence and reviews, never stored. */
export function taskProgress(state: ProductState): TaskProgress[] {
  const prd = approvedRevision(state, "prd")?.content;
  const plan = approvedRevision(state, "tasks")?.content;
  if (!prd || !plan) return [];

  const progress = plan.tasks.map((task): TaskProgress => {
    const last = state.evidence
      .filter((entry) => entry.input.taskId === task.id)
      .at(-1);
    if (!last || last.contractHash !== taskContractHash(task, prd)) {
      return { task, status: "ready", evidenceOutdated: Boolean(last) };
    }
    const review = state.reviews.find((entry) => entry.evidenceId === last.id);
    return {
      task,
      status: review?.decision ?? "in_review",
      evidence: last,
      evidenceOutdated: false,
    };
  });
  const accepted = new Set(
    progress
      .filter((entry) => entry.status === "accepted")
      .map((entry) => entry.task.id),
  );
  return progress.map((entry) =>
    entry.status === "ready" &&
    entry.task.dependsOn.some((dependency) => !accepted.has(dependency))
      ? { ...entry, status: "blocked" }
      : entry,
  );
}

function requireTask(state: ProductState, taskId: string): TaskProgress {
  const progress = taskProgress(state).find(
    (entry) => entry.task.id === taskId,
  );
  if (!progress) {
    throw new ProductLifecycleError(
      "NOT_FOUND",
      `${taskId} is not in the approved task plan.`,
    );
  }
  const plan = approvedRevision(state, "tasks");
  if (!plan || isStale(state, plan)) {
    throw new ProductLifecycleError(
      "CONFLICT",
      "The task plan is out of date and must be updated first.",
    );
  }
  return progress;
}

export function submitEvidence(
  state: ProductState,
  input: unknown,
  now = new Date(),
): ProductState {
  const evidence: TaskEvidenceInput = parse(
    () => parseContract(TaskEvidenceInputSchema, input),
    "The evidence does not match its contract.",
  );
  const { task, status } = requireTask(state, evidence.taskId);
  if (status === "blocked") {
    throw new ProductLifecycleError(
      "CONFLICT",
      `${task.id} still depends on tasks that are not accepted.`,
    );
  }
  if (
    state.repository &&
    evidence.pullRequestUrl &&
    !evidence.pullRequestUrl
      .toLowerCase()
      .startsWith(`https://github.com/${state.repository.toLowerCase()}/pull/`)
  ) {
    throw new ProductLifecycleError(
      "INVALID_INPUT",
      `The pull request is not in ${state.repository}.`,
    );
  }
  const prd = approvedRevision(state, "prd")!.content;
  const criteria = new Map(
    prd.requirements
      .flatMap((requirement) => requirement.acceptanceCriteria)
      .filter((criterion) => task.acceptanceCriterionIds.includes(criterion.id))
      .map((criterion) => [criterion.id, criterion]),
  );
  const seen = new Set<string>();
  const issues = evidence.results.flatMap((result) => {
    const path = `/results/${result.criterionId}`;
    const criterion = criteria.get(result.criterionId);
    if (!criterion) return [{ path, message: `Not part of ${task.id}.` }];
    if (seen.has(result.criterionId)) {
      return [{ path, message: "Reported twice." }];
    }
    seen.add(result.criterionId);
    if (result.outcome !== "passed") return [];
    if (result.exitCode !== undefined && result.exitCode !== 0) {
      return [{ path, message: "A pass cannot have a non-zero exit code." }];
    }
    if (
      criterion.verification === "automated" &&
      (!result.command || result.exitCode !== 0)
    ) {
      return [
        { path, message: "An automated pass needs a command and exit code 0." },
      ];
    }
    if (criterion.verification === "manual" && !result.reference) {
      return [{ path, message: "A manual pass needs a reference." }];
    }
    return [];
  });
  if (issues.length > 0) {
    throw new ProductLifecycleError(
      "INVALID_INPUT",
      "The evidence is incomplete.",
      issues,
    );
  }
  return {
    ...state,
    evidence: [
      ...state.evidence,
      {
        id: `EVD-${String(state.evidence.length + 1).padStart(3, "0")}`,
        input: { ...evidence, submittedBy: requireActor(evidence.submittedBy) },
        contractHash: taskContractHash(task, prd),
        submittedAt: now.toISOString(),
      },
    ],
  };
}

/** Links the GitHub repository that receives issues and proves evidence. */
export function connectRepository(
  state: ProductState,
  repository: string,
): ProductState {
  const value = parse(
    () => parseContract(GitHubRepositorySchema, repository.trim()),
    "Write the repository as owner/name.",
  );
  if (state.repository?.toLowerCase() === value.toLowerCase()) return state;
  if (state.issues.length > 0) {
    throw new ProductLifecycleError(
      "CONFLICT",
      `Issues were already published to ${state.repository}.`,
    );
  }
  return { ...state, repository: value };
}

export function recordIssues(
  state: ProductState,
  issues: readonly TaskIssue[],
): ProductState {
  const updated = new Map(state.issues.map((issue) => [issue.taskId, issue]));
  for (const issue of issues) updated.set(issue.taskId, issue);
  return { ...state, issues: [...updated.values()] };
}

export function recordEvidenceCheck(
  state: ProductState,
  evidenceId: string,
  input: EvidenceCheck,
): ProductState {
  const check = parse(
    () => parseContract(EvidenceCheckSchema, input),
    "The GitHub check result is invalid.",
  );
  return {
    ...state,
    evidence: state.evidence.map((entry) =>
      entry.id === evidenceId ? { ...entry, check } : entry,
    ),
  };
}

/** Why connected GitHub data does not support this evidence, if it does not. */
export function checkProblem(
  state: ProductState,
  evidence: ProductState["evidence"][number],
): string | undefined {
  if (!state.repository) return undefined;
  const { check } = evidence;
  if (!check || check.repository !== state.repository) {
    return "Check the commit on GitHub before accepting this task.";
  }
  if (!check.commitFound) return `The commit is not in ${state.repository}.`;
  if (check.pullRequestContainsCommit === false) {
    return "The pull request does not contain the commit.";
  }
  if (check.ci === "failure") return "CI failed for this commit.";
  if (check.ci === "pending") return "CI is still running for this commit.";
  return undefined;
}

export function reviewTask(
  state: ProductState,
  taskId: string,
  review: {
    reviewedBy: string;
    decision: "accepted" | "rejected";
    note: string;
  },
  now = new Date(),
): ProductState {
  const reviewedBy = requireActor(review.reviewedBy);
  const { task, status, evidence } = requireTask(state, taskId);
  if (status !== "in_review" || !evidence) {
    throw new ProductLifecycleError(
      "CONFLICT",
      `${taskId} has no evidence waiting for review.`,
    );
  }
  if (
    reviewedBy.toLowerCase() === evidence.input.submittedBy.trim().toLowerCase()
  ) {
    throw new ProductLifecycleError(
      "CONFLICT",
      "A builder cannot review their own work.",
    );
  }
  if (!review.note.trim()) {
    throw new ProductLifecycleError("INVALID_INPUT", "A note is required.");
  }
  if (review.decision === "accepted") {
    const problem = checkProblem(state, evidence);
    if (problem) throw new ProductLifecycleError("CONFLICT", problem);
    const missing = task.acceptanceCriterionIds.filter(
      (criterionId) =>
        !evidence.input.results.some(
          (result) =>
            result.criterionId === criterionId && result.outcome === "passed",
        ),
    );
    if (missing.length > 0) {
      throw new ProductLifecycleError(
        "CONFLICT",
        `${taskId} cannot be accepted: ${missing.join(", ")} not passed.`,
      );
    }
  }
  return {
    ...state,
    reviews: [
      ...state.reviews,
      {
        evidenceId: evidence.id,
        reviewedBy,
        decision: review.decision,
        note: review.note.trim(),
        reviewedAt: now.toISOString(),
      },
    ],
  };
}
