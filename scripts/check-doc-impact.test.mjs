import assert from "node:assert/strict";
import test from "node:test";

import { evaluateDocumentationImpact } from "./check-doc-impact.mjs";

test("does not require docs for unrelated implementation changes", () => {
  const result = evaluateDocumentationImpact([
    "packages/database/src/outbox-store.ts",
    "packages/domain/test/project.test.mjs",
  ]);
  assert.equal(result.ok, true);
  assert.equal(result.required, false);
});

test("requires docs for API and shared contract changes", () => {
  const result = evaluateDocumentationImpact([
    "apps/api/src/app.ts",
    "packages/contracts/src/index.ts",
  ]);
  assert.equal(result.ok, false);
  assert.equal(result.implementation.length, 2);
});

test("accepts API or contract changes accompanied by Markdown docs", () => {
  const result = evaluateDocumentationImpact([
    "apps/api/src/app.ts",
    "docs/API.md",
  ]);
  assert.equal(result.ok, true);
  assert.equal(result.documentation.length, 1);
});
