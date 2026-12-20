import { execFileSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";

const API_OR_CONTRACT = [
  /^apps\/api\/src\//,
  /^apps\/api\/package\.json$/,
  /^packages\/contracts\/src\//,
  /^packages\/contracts\/package\.json$/,
];
const DOCUMENTATION = [
  /^docs\/.+\.mdx?$/i,
  /^README\.md$/i,
  /^CONTRIBUTING\.md$/i,
  /^apps\/api\/README\.md$/i,
];

export function evaluateDocumentationImpact(changedFiles) {
  const files = changedFiles.map((file) => file.replace(/\\/g, "/"));
  const implementation = files.filter((file) =>
    API_OR_CONTRACT.some((pattern) => pattern.test(file)),
  );
  const documentation = files.filter((file) =>
    DOCUMENTATION.some((pattern) => pattern.test(file)),
  );
  const required = implementation.length > 0;
  const ok = !required || documentation.length > 0;
  return {
    ok,
    required,
    implementation,
    documentation,
    findings: ok
      ? []
      : [
          "API or shared contract source changed without a Markdown documentation update.",
        ],
  };
}

export function changedFilesFromGit(root, baseRef) {
  const output = execFileSync(
    "git",
    ["diff", "--name-only", baseRef + "...HEAD"],
    {
      cwd: root,
      encoding: "utf8",
    },
  );
  return output.split(/\r?\n/).filter(Boolean);
}

async function main() {
  const root = path.resolve(process.cwd());
  const requestedBase = process.argv[2] ?? process.env.GITHUB_BASE_REF;
  if (!requestedBase) {
    console.error("Usage: node scripts/check-doc-impact.mjs <git-base-ref>");
    process.exitCode = 2;
    return;
  }
  const baseRef = requestedBase.includes("/")
    ? requestedBase
    : "origin/" + requestedBase;
  let changedFiles;
  try {
    changedFiles = changedFilesFromGit(root, baseRef);
  } catch (error) {
    console.error("Unable to compare with " + baseRef + ": " + error.message);
    process.exitCode = 2;
    return;
  }
  const result = evaluateDocumentationImpact(changedFiles);
  if (result.ok) {
    console.log(
      result.required
        ? "Documentation impact passed (" +
            result.implementation.length +
            " API/contract files, " +
            result.documentation.length +
            " docs)."
        : "Documentation impact passed (no API or contract source changes).",
    );
  } else {
    result.findings.forEach((finding) => console.error(finding));
    console.error("Implementation files: " + result.implementation.join(", "));
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
)
  await main();
