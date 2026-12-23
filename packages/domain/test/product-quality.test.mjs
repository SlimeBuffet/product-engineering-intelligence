import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  approveStage,
  buildReviewPrompt,
  buildStagePrompt,
  checkContrast,
  compileDocuments,
  contrastRatio,
  createProduct,
  designScreens,
  loadProduct,
  PRODUCT_STAGES,
  proposeRevision,
  recordReview,
  reviewQuality,
} from "../dist/index.js";

const contents = Object.fromEntries(
  await Promise.all(
    PRODUCT_STAGES.map(async (stage) => [
      stage,
      JSON.parse(
        await readFile(
          new URL(
            `../../../examples/family-finance/${stage}.json`,
            import.meta.url,
          ),
          "utf8",
        ),
      ),
    ]),
  ),
);
const by = { kind: "import", name: "test" };

/** Approves everything before `stage`, then proposes edited content for it. */
function productAt(stage, change = () => {}) {
  let state = createProduct("Ide");
  for (const entry of PRODUCT_STAGES) {
    const content = structuredClone(contents[entry]);
    if (entry === stage) change(content);
    state = proposeRevision(state, entry, content, by);
    if (entry === stage) return state;
    state = approveStage(state, entry, "Owner");
  }
  return state;
}
const codes = (stage, change) =>
  reviewQuality(productAt(stage, change), stage).map((item) => item.code);

test("contrast matches the WCAG reference values", () => {
  assert.equal(contrastRatio("#000000", "#ffffff"), 21);
  assert.equal(contrastRatio("#777777", "#FFFFFF").toFixed(2), "4.48");
});

test("an unreadable or unknown color pair is rejected", () => {
  const withPair = (pair) => () =>
    productAt("ux", (ux) => ux.designSystem.contrastPairs.push(pair));
  const reason = (pattern) => (error) => {
    assert.match(error.issues[0].message, pattern);
    return true;
  };
  assert.throws(
    withPair({ foreground: "surface", background: "background", use: "text" }),
    reason(/surface on background has contrast 1\.\d+:1; text needs 4\.5:1/),
  );
  assert.throws(
    withPair({ foreground: "ghost", background: "background", use: "ui" }),
    reason(/not a color token/),
  );
});

test("the worked example passes the automatic quality review", () => {
  for (const stage of PRODUCT_STAGES) {
    assert.deepEqual(codes(stage), [], stage);
  }
  assert.ok(
    checkContrast(contents.ux.designSystem).every((pair) => pair.passes),
  );
});

test("the quality review finds weak content in every stage", () => {
  const cases = [
    ["discovery", (v) => (v.assumptions = []), "assumptions_missing"],
    [
      "prd",
      (v) =>
        (v.requirements[0].acceptanceCriteria[0].statement =
          "Halaman mudah dipakai."),
      "criterion_vague",
    ],
    [
      "prd",
      (v) => (v.successMetrics[0].target = "Naik"),
      "metric_unmeasurable",
    ],
    [
      "prd",
      (v) => v.requirements.forEach((item) => (item.priority = "must")),
      "priorities_flat",
    ],
    ["ux", (v) => delete v.designSystem.contrastPairs, "contrast_undeclared"],
    [
      "ux",
      (v) => (v.designSystem.typography[3].specification = "Inter 10/14"),
      "text_too_small",
    ],
    ["ux", (v) => delete v.designSystem.avoid, "design_incomplete"],
    [
      "architecture",
      (v) => (v.security = v.security.filter((item) => item.id !== "SEC-001")),
      "security_uncovered",
    ],
    [
      "architecture",
      (v) => (v.endpoints[0].access = "Public"),
      "write_access_unclear",
    ],
    [
      "tasks",
      (v) => (v.tasks[0].scopeIn = Array.from({ length: 9 }, () => "Bagian")),
      "task_too_large",
    ],
  ];
  for (const [stage, change, code] of cases) {
    assert.ok(codes(stage, change).includes(code), code);
  }
});

test("a measurable criterion is not called vague", () => {
  assert.deepEqual(
    codes("prd", (value) => {
      value.requirements[0].acceptanceCriteria[0].statement =
        "Halaman terbuka cepat, di bawah 2 detik.";
    }),
    [],
  );
});

test("products created before the design fields still load", () => {
  const state = productAt("ux", (ux) => {
    for (const field of [
      "direction",
      "shape",
      "elevation",
      "motion",
      "responsive",
      "avoid",
      "contrastPairs",
    ]) {
      delete ux.designSystem[field];
    }
  });
  delete state.screenImages;
  assert.doesNotThrow(() => loadProduct(JSON.parse(JSON.stringify(state))));
  assert.doesNotThrow(() => compileDocuments(state));
});

test("an advisory review scores every dimension and approves nothing", () => {
  const state = productAt("discovery");
  const entry = (dimension) => ({
    dimension,
    score: 3,
    evidence: "problem",
    suggestion: "Sebutkan kapan masalah terjadi.",
  });
  const review = (...names) => ({ dimensions: names.map(entry) });
  assert.throws(
    () => recordReview(state, "discovery", review("problem_clarity"), "AI"),
    /must score exactly/,
  );
  const reviewed = recordReview(
    state,
    "discovery",
    review("problem_clarity", "user_evidence", "assumption_visibility"),
    "AI",
  );
  assert.equal(reviewed.revisions[0].review.reviewedBy, "AI");
  assert.equal(reviewed.revisions[0].approval, undefined);
  assert.equal(buildReviewPrompt(state, "discovery").output, "review");
});

test("design references reach only the UX prompt", () => {
  const state = productAt("prd");
  const approved = approveStage(state, "prd", "Owner");
  const options = { designReferences: { similarProducts: ["Finance"] } };
  const input = (current, stage) =>
    JSON.parse(buildStagePrompt(current, stage, options).user);
  assert.deepEqual(
    input(approved, "ux").designReferences,
    options.designReferences,
  );
  assert.equal(input(approved, "prd").designReferences, undefined);
});

test("design documents and agent instructions are compiled", () => {
  let state = productAt("tasks");
  state = approveStage(state, "tasks", "Owner");
  const files = compileDocuments(state);
  assert.match(files.get("DESIGN.md"), /Avoid:/);
  assert.match(files.get("AGENTS.md"), /TASK-001/);
  const [first, second] = designScreens(state);
  assert.notEqual(first.designHash, second.designHash);
  assert.ok(first.prompt.includes(first.name));
  assert.ok(!first.prompt.includes(`## ${second.name}`));
});
