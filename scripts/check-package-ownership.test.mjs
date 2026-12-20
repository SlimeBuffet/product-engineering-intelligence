import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { checkPackageOwnership } from "./check-package-ownership.mjs";

async function withFixture(run) {
  const root = await mkdtemp(path.join(os.tmpdir(), "pei-owners-"));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function writeJson(root, name, value) {
  const destination = path.join(root, name);
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, JSON.stringify(value, null, 2), "utf8");
}

test("accepts packages whose manifests match their workspace owner", async () => {
  await withFixture(async (root) => {
    await writeJson(root, "package.json", {
      workspaces: ["apps/*", "packages/*"],
    });
    await writeJson(root, "packages/contracts/package.json", {
      name: "@pei/contracts",
      version: "0.1.0",
      private: true,
    });
    await writeJson(root, "apps/api/package.json", {
      name: "@pei/api",
      version: "0.1.0",
      private: true,
      dependencies: { "@pei/contracts": "0.1.0" },
    });
    const result = await checkPackageOwnership(root);
    assert.deepEqual(result.findings, []);
    assert.equal(result.packages, 2);
  });
});

test("rejects ownership, privacy, missing dependency, and export violations", async () => {
  await withFixture(async (root) => {
    await writeJson(root, "package.json", {
      workspaces: ["apps/*", "packages/*"],
    });
    await writeJson(root, "packages/contracts/package.json", {
      name: "@vendor/contracts",
      version: "latest",
      private: false,
      exports: { ".": { import: "../outside.js" } },
    });
    await writeJson(root, "apps/api/package.json", {
      name: "@pei/api",
      version: "0.1.0",
      private: true,
      dependencies: { "@pei/missing": "0.1.0" },
    });
    const result = await checkPackageOwnership(root);
    assert.ok(
      result.findings.some((finding) =>
        finding.includes("expected package name"),
      ),
    );
    assert.ok(
      result.findings.some((finding) => finding.includes("must be private")),
    );
    assert.ok(
      result.findings.some((finding) => finding.includes("unowned package")),
    );
    assert.ok(
      result.findings.some((finding) =>
        finding.includes("escapes package boundary"),
      ),
    );
  });
});
