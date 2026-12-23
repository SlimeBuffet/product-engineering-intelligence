import Type from "typebox";

/**
 * Contracts for the idea-to-execution lifecycle. Every stage output is
 * untrusted model or human input until it satisfies these schemas and the
 * cross-reference rules enforced by the domain package.
 */
export const PRODUCT_LIFECYCLE_VERSION = "product-lifecycle.v1" as const;

const strict = { additionalProperties: false } as const;
const id = (prefix: string) =>
  Type.String({ pattern: `^${prefix}-[0-9]{3}$`, maxLength: 16 });
const text = (maxLength = 1000) =>
  Type.String({ minLength: 1, maxLength, pattern: "\\S" });
const list = <T extends Type.TSchema>(item: T, minItems = 0, maxItems = 60) =>
  Type.Array(item, { minItems, maxItems });
const literals = <const T extends string[]>(values: readonly [...T]) =>
  Type.Enum(values);

const RequirementId = id("REQ");
const CriterionId = Type.String({ pattern: "^AC-[0-9]{3}-[0-9]{1,2}$" });
const ScreenId = id("SCR");
const TaskId = id("TASK");
const requirementIds = list(RequirementId, 1);

export const ProductStageSchema = literals([
  "discovery",
  "prd",
  "ux",
  "architecture",
  "tasks",
]);

export const DiscoverySchema = Type.Object(
  {
    productName: text(120),
    summary: text(2000),
    // English search terms for the design catalog. Optional so that products
    // created before the catalog existed still load.
    designKeywords: Type.Optional(list(text(40), 1, 12)),
    problem: text(3000),
    targetUsers: list(
      Type.Object(
        {
          id: id("USR"),
          name: text(120),
          description: text(),
          needs: list(text(500), 1, 12),
        },
        strict,
      ),
      1,
      12,
    ),
    competitors: list(
      Type.Object(
        {
          name: text(120),
          strengths: list(text(500), 0, 10),
          gaps: list(text(500), 0, 10),
        },
        strict,
      ),
      0,
      12,
    ),
    opportunities: list(text(), 1, 20),
    assumptions: list(
      Type.Object(
        {
          id: id("ASM"),
          statement: text(),
          riskIfWrong: text(),
        },
        strict,
      ),
      0,
      30,
    ),
    openQuestions: list(
      Type.Object(
        { id: id("QST"), question: text(), whyItMatters: text() },
        strict,
      ),
      0,
      30,
    ),
  },
  strict,
);

export const RequirementSchema = Type.Object(
  {
    id: RequirementId,
    type: literals([
      "functional",
      "non_functional",
      "security",
      "data",
      "operational",
    ]),
    title: text(160),
    statement: text(2000),
    rationale: text(2000),
    priority: literals(["must", "should", "could"]),
    userStoryIds: list(id("STY"), 0, 20),
    acceptanceCriteria: list(
      Type.Object(
        {
          id: CriterionId,
          statement: text(),
          verification: literals(["automated", "manual"]),
        },
        strict,
      ),
      1,
      20,
    ),
  },
  strict,
);

export const PrdSchema = Type.Object(
  {
    overview: text(4000),
    goals: list(text(500), 1, 20),
    nonGoals: list(text(500), 1, 20),
    successMetrics: list(
      Type.Object({ metric: text(300), target: text(300) }, strict),
      1,
      20,
    ),
    userStories: list(
      Type.Object(
        {
          id: id("STY"),
          userId: id("USR"),
          want: text(500),
          benefit: text(500),
        },
        strict,
      ),
      1,
      80,
    ),
    requirements: list(RequirementSchema, 1, 100),
  },
  strict,
);

export const UxSchema = Type.Object(
  {
    designSystem: Type.Object(
      {
        principles: list(text(500), 1, 10),
        colors: list(
          Type.Object(
            {
              token: text(60),
              value: Type.String({ pattern: "^#[0-9a-fA-F]{6}$" }),
              usage: text(300),
            },
            strict,
          ),
          3,
          30,
        ),
        typography: list(
          Type.Object({ role: text(60), specification: text(300) }, strict),
          1,
          12,
        ),
        spacing: text(500),
        // Optional for products created earlier; the quality review reports
        // whatever is missing.
        direction: Type.Optional(text(1000)),
        shape: Type.Optional(text(500)),
        elevation: Type.Optional(text(500)),
        motion: Type.Optional(text(500)),
        responsive: Type.Optional(text(1000)),
        avoid: Type.Optional(list(text(300), 1, 20)),
        contrastPairs: Type.Optional(
          list(
            Type.Object(
              {
                foreground: text(60),
                background: text(60),
                use: literals(["text", "large_text", "ui"]),
              },
              strict,
            ),
            1,
            40,
          ),
        ),
        components: list(
          Type.Object({ name: text(80), behavior: text(500) }, strict),
          1,
          40,
        ),
      },
      strict,
    ),
    screens: list(
      Type.Object(
        {
          id: ScreenId,
          name: text(120),
          route: Type.String({ pattern: "^/[^\\s`<>|]*$", maxLength: 200 }),
          parentScreenId: Type.Optional(ScreenId),
          purpose: text(),
          requirementIds,
          regions: list(
            Type.Object(
              { name: text(80), contents: list(text(300), 1, 20) },
              strict,
            ),
            1,
            12,
          ),
          states: list(
            Type.Object({ name: text(80), behavior: text(500) }, strict),
            1,
            12,
          ),
        },
        strict,
      ),
      1,
      60,
    ),
    flows: list(
      Type.Object(
        {
          id: id("FLW"),
          name: text(160),
          requirementIds,
          steps: list(
            Type.Object(
              { screenId: ScreenId, action: text(500), outcome: text(500) },
              strict,
            ),
            1,
            30,
          ),
        },
        strict,
      ),
      1,
      40,
    ),
  },
  strict,
);

export const ArchitectureSchema = Type.Object(
  {
    overview: text(4000),
    components: list(
      Type.Object(
        {
          id: id("CMP"),
          name: text(120),
          layer: literals([
            "frontend",
            "backend",
            "data",
            "integration",
            "infrastructure",
          ]),
          responsibility: text(),
          technology: text(300),
          requirementIds,
        },
        strict,
      ),
      1,
      40,
    ),
    entities: list(
      Type.Object(
        {
          id: id("ENT"),
          name: text(120),
          requirementIds,
          fields: list(
            Type.Object(
              {
                name: text(80),
                type: text(80),
                required: Type.Boolean(),
                notes: Type.Optional(text(300)),
              },
              strict,
            ),
            1,
            60,
          ),
        },
        strict,
      ),
      0,
      60,
    ),
    endpoints: list(
      Type.Object(
        {
          id: id("API"),
          method: literals(["GET", "POST", "PUT", "PATCH", "DELETE"]),
          path: Type.String({ pattern: "^/[^\\s`<>|]*$", maxLength: 300 }),
          summary: text(500),
          access: text(300),
          requirementIds,
        },
        strict,
      ),
      0,
      120,
    ),
    security: list(
      Type.Object(
        {
          id: id("SEC"),
          threat: text(500),
          control: text(),
          requirementIds,
        },
        strict,
      ),
      1,
      40,
    ),
    decisions: list(
      Type.Object(
        {
          id: id("DEC"),
          title: text(200),
          choice: text(),
          alternatives: list(text(500), 1, 10),
          consequences: text(),
        },
        strict,
      ),
      1,
      30,
    ),
    infrastructure: list(
      Type.Object({ name: text(120), purpose: text(500) }, strict),
      1,
      30,
    ),
  },
  strict,
);

export const DesignRefSchema = Type.String({
  pattern: "^(SCR|FLW|CMP|ENT|API|SEC|DEC)-[0-9]{3}$",
});

export const ProductTaskSchema = Type.Object(
  {
    id: TaskId,
    title: text(160),
    objective: text(),
    type: literals([
      "implementation",
      "design",
      "test",
      "documentation",
      "operations",
    ]),
    priority: literals(["critical", "high", "medium", "low"]),
    risk: literals(["low", "medium", "high", "critical"]),
    scopeIn: list(text(500), 1, 20),
    scopeOut: list(text(500), 1, 20),
    requirementIds,
    acceptanceCriterionIds: list(CriterionId, 1),
    designRefs: list(DesignRefSchema, 0, 60),
    dependsOn: list(TaskId, 0, 40),
    deliverables: list(text(500), 1, 20),
    implementationPlan: list(text(), 1, 20),
    testPlan: list(text(500), 1, 20),
  },
  strict,
);

export const TaskPlanSchema = Type.Object(
  { tasks: list(ProductTaskSchema, 1, 120) },
  strict,
);

/** Submitted by a builder (human or agent). It is evidence, not acceptance. */
export const TaskEvidenceInputSchema = Type.Object(
  {
    taskId: TaskId,
    submittedBy: text(128),
    commitSha: Type.String({ pattern: "^[0-9a-f]{40}$" }),
    pullRequestUrl: Type.Optional(
      Type.String({
        pattern:
          "^https://github\\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/pull/[0-9]+$",
        maxLength: 300,
      }),
    ),
    summary: text(4000),
    results: list(
      Type.Object(
        {
          criterionId: CriterionId,
          outcome: literals(["passed", "failed"]),
          command: Type.Optional(text(1000)),
          exitCode: Type.Optional(Type.Integer()),
          reference: Type.Optional(text(2048)),
        },
        strict,
      ),
      1,
    ),
  },
  strict,
);

export const GitHubRepositorySchema = Type.String({
  pattern: "^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}$",
});

/** What GitHub itself reports about submitted evidence. */
export const EvidenceCheckSchema = Type.Object(
  {
    repository: GitHubRepositorySchema,
    commitFound: Type.Boolean(),
    // Absent when the evidence names no pull request.
    pullRequestContainsCommit: Type.Optional(Type.Boolean()),
    // "none" means the commit has no CI results at all.
    ci: literals(["success", "failure", "pending", "none"]),
    checkedAt: Type.String({ minLength: 20, maxLength: 40 }),
  },
  strict,
);

export const TaskIssueSchema = Type.Object(
  {
    taskId: TaskId,
    number: Type.Integer({ minimum: 1 }),
    url: Type.String({ pattern: "^https://", maxLength: 500 }),
  },
  strict,
);

const Sha256 = Type.String({ pattern: "^[0-9a-f]{64}$" });
const Timestamp = Type.String({ minLength: 20, maxLength: 40 });

export const REVIEW_DIMENSIONS = {
  discovery: ["problem_clarity", "user_evidence", "assumption_visibility"],
  prd: ["testability", "scope_control", "completeness"],
  ux: ["task_focus", "visual_direction", "states_and_errors", "accessibility"],
  architecture: ["simplicity", "security", "requirement_fit"],
  tasks: ["independence", "clarity", "test_strength"],
} as const;

/** Advisory second opinion from a model. It never approves or blocks. */
export const StageReviewSchema = Type.Object(
  {
    dimensions: list(
      Type.Object(
        {
          dimension: literals([
            ...REVIEW_DIMENSIONS.discovery,
            ...REVIEW_DIMENSIONS.prd,
            ...REVIEW_DIMENSIONS.ux,
            ...REVIEW_DIMENSIONS.architecture,
            ...REVIEW_DIMENSIONS.tasks,
          ]),
          score: Type.Integer({ minimum: 0, maximum: 5 }),
          evidence: text(),
          suggestion: text(),
        },
        strict,
      ),
      1,
      8,
    ),
  },
  strict,
);

export const ScreenImageSchema = Type.Object(
  {
    screenId: ScreenId,
    // The screen and design system that the picture was generated from.
    designHash: Sha256,
    projectId: text(200),
    remoteScreenId: text(200),
    createdAt: Timestamp,
  },
  strict,
);

export const ArtifactRevisionSchema = Type.Object(
  {
    stage: ProductStageSchema,
    revision: Type.Integer({ minimum: 1 }),
    contentHash: Sha256,
    sources: list(
      Type.Object(
        {
          stage: ProductStageSchema,
          revision: Type.Integer({ minimum: 1 }),
          contentHash: Sha256,
        },
        strict,
      ),
      0,
      5,
    ),
    producedBy: Type.Object(
      {
        kind: literals(["model", "import"]),
        name: text(300),
      },
      strict,
    ),
    createdAt: Timestamp,
    approval: Type.Optional(
      Type.Object({ approvedBy: text(128), approvedAt: Timestamp }, strict),
    ),
    review: Type.Optional(
      Type.Object(
        {
          reviewedBy: text(300),
          reviewedAt: Timestamp,
          result: StageReviewSchema,
        },
        strict,
      ),
    ),
    // Validated separately against the schema selected by `stage`.
    content: Type.Unknown(),
  },
  strict,
);

export const ProductStateSchema = Type.Object(
  {
    schemaVersion: Type.Literal(PRODUCT_LIFECYCLE_VERSION),
    productId: Type.String({ pattern: "^[0-9a-f-]{36}$" }),
    idea: text(10_000),
    createdAt: Timestamp,
    repository: Type.Optional(GitHubRepositorySchema),
    issues: Type.Array(TaskIssueSchema, { maxItems: 1_000 }),
    screenImages: Type.Optional(
      Type.Array(ScreenImageSchema, { maxItems: 200 }),
    ),
    revisions: Type.Array(ArtifactRevisionSchema, { maxItems: 2_000 }),
    evidence: Type.Array(
      Type.Object(
        {
          id: id("EVD"),
          input: TaskEvidenceInputSchema,
          contractHash: Sha256,
          submittedAt: Timestamp,
          check: Type.Optional(EvidenceCheckSchema),
        },
        strict,
      ),
      { maxItems: 999 },
    ),
    reviews: Type.Array(
      Type.Object(
        {
          evidenceId: id("EVD"),
          reviewedBy: text(128),
          decision: literals(["accepted", "rejected"]),
          note: text(4000),
          reviewedAt: Timestamp,
        },
        strict,
      ),
      { maxItems: 999 },
    ),
  },
  strict,
);

export type ProductStage = Type.Static<typeof ProductStageSchema>;
export type Discovery = Type.Static<typeof DiscoverySchema>;
export type Requirement = Type.Static<typeof RequirementSchema>;
export type Prd = Type.Static<typeof PrdSchema>;
export type Ux = Type.Static<typeof UxSchema>;
export type Architecture = Type.Static<typeof ArchitectureSchema>;
export type ProductTask = Type.Static<typeof ProductTaskSchema>;
export type TaskPlan = Type.Static<typeof TaskPlanSchema>;
export type TaskEvidenceInput = Type.Static<typeof TaskEvidenceInputSchema>;
export type ArtifactRevision = Type.Static<typeof ArtifactRevisionSchema>;
export type StageReview = Type.Static<typeof StageReviewSchema>;
export type ScreenImage = Type.Static<typeof ScreenImageSchema>;
export type EvidenceCheck = Type.Static<typeof EvidenceCheckSchema>;
export type TaskIssue = Type.Static<typeof TaskIssueSchema>;
export type ProductState = Type.Static<typeof ProductStateSchema>;

export interface ProductStageContent {
  discovery: Discovery;
  prd: Prd;
  ux: Ux;
  architecture: Architecture;
  tasks: TaskPlan;
}

export const PRODUCT_STAGE_SCHEMAS = {
  discovery: DiscoverySchema,
  prd: PrdSchema,
  ux: UxSchema,
  architecture: ArchitectureSchema,
  tasks: TaskPlanSchema,
} as const;
