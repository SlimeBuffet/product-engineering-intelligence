import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  checkAdrIndex,
  checkAdrStandards,
  checkMarkdownLinks,
  extractMarkdownLinks,
  headingAnchors,
} from "./check-docs.mjs";

async function withFixture(run) {
  const root = await mkdtemp(path.join(os.tmpdir(), "pei-docs-"));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function write(root, name, content) {
  const destination = path.join(root, name);
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, content, "utf8");
}

test("extracts inline and reference links but ignores fenced examples", () => {
  const source = [
    "[guide](docs/guide.md)",
    "[api][api-ref]",
    "[api-ref]: docs/api.md",
    "```md",
    "[ignored](missing.md)",
    "```",
  ].join("\n");
  assert.deepEqual(
    extractMarkdownLinks(source).map((link) => link.target),
    ["docs/guide.md", "docs/api.md"],
  );
});

test("generates heading anchors with duplicate suffixes", () => {
  const anchors = headingAnchors(
    "# Getting Started\n## API Contracts\n## API Contracts\n",
  );
  assert.ok(anchors.has("getting-started"));
  assert.ok(anchors.has("api-contracts"));
  assert.ok(anchors.has("api-contracts-1"));
});

test("reports missing Markdown targets and fragments", async () => {
  await withFixture(async (root) => {
    await write(
      root,
      "README.md",
      [
        "[guide](docs/guide.md#usage)",
        "[missing](docs/missing.md)",
        "[bad anchor](docs/guide.md#absent)",
        "[external](https://example.com)",
      ].join("\n"),
    );
    await write(root, "docs/guide.md", "# Guide\n\n## Usage\n");
    const result = await checkMarkdownLinks(root);
    assert.equal(result.findings.length, 2);
    assert.match(result.findings.join("\n"), /target does not exist/);
    assert.match(result.findings.join("\n"), /fragment not found/);
  });
});

test("rejects links escaping the repository", async () => {
  await withFixture(async (root) => {
    await write(root, "README.md", "[outside](../../outside.md)");
    const result = await checkMarkdownLinks(root);
    assert.match(result.findings.join("\n"), /escapes repository root/);
  });
});

test("enforces ADR metadata and required sections", async () => {
  await withFixture(async (root) => {
    const valid = [
      "# ADR-0001: Sample",
      "- Status: Accepted",
      "- Date: 2026-12-20",
      "- Decision owners: Maintainers",
      "- Scope: Test",
      "## Context",
      "## Decision",
      "## Alternatives considered",
      "## Consequences",
      "## Validation",
    ].join("\n");
    await write(root, "docs/adr/ADR-0001-sample.md", valid);
    const good = await checkAdrStandards(root, ["docs/adr/ADR-0001-sample.md"]);
    assert.deepEqual(good.findings, []);

    await write(
      root,
      "docs/adr/ADR-0002-incomplete.md",
      "# ADR-0002: Incomplete\n",
    );
    const bad = await checkAdrStandards(root, [
      "docs/adr/ADR-0001-sample.md",
      "docs/adr/ADR-0002-incomplete.md",
    ]);
    assert.ok(
      bad.findings.some((finding) =>
        finding.includes("missing ADR metadata: Status"),
      ),
    );
    assert.ok(
      bad.findings.some((finding) =>
        finding.includes("missing ADR section: Context"),
      ),
    );
  });
});

test("rejects duplicate ADR numbers and mismatched headings", async () => {
  await withFixture(async (root) => {
    const adr = (heading) =>
      [
        "# " + heading,
        "- Status: Proposed",
        "- Date: 2026-12-20",
        "- Decision owners: Maintainers",
        "- Scope: Test",
        "## Context",
        "## Decision",
        "## Alternatives considered",
        "## Consequences",
        "## Validation",
      ].join("\n");
    await write(root, "docs/adr/ADR-0008-first.md", adr("ADR-0008: First"));
    await write(root, "docs/adr/ADR-0008-second.md", adr("ADR-0008: Second"));
    await write(
      root,
      "docs/adr/ADR-0009-wrong-heading.md",
      adr("ADR-0010: Wrong"),
    );

    const result = await checkAdrStandards(root, [
      "docs/adr/ADR-0008-first.md",
      "docs/adr/ADR-0008-second.md",
      "docs/adr/ADR-0009-wrong-heading.md",
    ]);

    assert.ok(
      result.findings.some((finding) =>
        finding.includes("duplicate ADR number ADR-0008"),
      ),
    );
    assert.ok(
      result.findings.some((finding) =>
        finding.includes("filename identifier ADR-0009"),
      ),
    );
  });
});

test("requires every numbered ADR to appear in the ADR index", async () => {
  await withFixture(async (root) => {
    await write(root, "docs/adr/README.md", "[ADR 0008](ADR-0008-sample.md)\n");
    await write(root, "docs/adr/ADR-0008-sample.md", "# ADR-0008: Sample\n");
    await write(root, "docs/adr/ADR-0009-missing.md", "# ADR-0009: Missing\n");

    const result = await checkAdrIndex(root, [
      "docs/adr/README.md",
      "docs/adr/ADR-0008-sample.md",
      "docs/adr/ADR-0009-missing.md",
    ]);

    assert.deepEqual(result.findings, [
      [
        "docs/adr/README.md: ADR is missing from the index:",
        "docs/adr/ADR-0009-missing.md",
      ].join(" "),
    ]);
  });
});


test("detects numbered ADR files with missing or malformed slugs", async () => {
  await withFixture(async (root) => {
    const malformed = [
      "# ADR-0011: Missing filename slug",
      "- Status: Proposed",
      "- Date: 2026-12-20",
      "- Decision owners: Maintainers",
      "- Scope: Test",
      "## Context",
      "## Decision",
      "## Alternatives considered",
      "## Consequences",
      "## Validation",
    ].join("\\n");
    await write(root, "docs/adr/ADR-0011.md", malformed);
    await write(root, "docs/adr/README.md", "# ADR index\\n");

    const files = [
      "docs/adr/ADR-0011.md",
      "docs/adr/README.md",
    ];
    const standards = await checkAdrStandards(root, files);
    const index = await checkAdrIndex(root, files);

    assert.ok(
      standards.findings.some((finding) =>
        finding.includes("ADR filename must use the format ADR-####-slug.md"),
      ),
    );
    assert.deepEqual(index.findings, [
      "docs/adr/README.md: ADR is missing from the index: docs/adr/ADR-0011.md",
    ]);
  });
});
