import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

async function readJson(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

function matchesWorkspace(pattern, directory) {
  if (!pattern.includes("*")) return pattern === directory;
  const [prefix, suffix = ""] = pattern.split("*");
  if (!directory.startsWith(prefix) || !directory.endsWith(suffix))
    return false;
  const middle = directory.slice(
    prefix.length,
    directory.length - suffix.length,
  );
  return middle.length > 0 && !middle.includes("/");
}

function collectExports(value, result = []) {
  if (typeof value === "string") result.push(value);
  else if (Array.isArray(value))
    value.forEach((entry) => collectExports(entry, result));
  else if (value && typeof value === "object")
    Object.values(value).forEach((entry) => collectExports(entry, result));
  return result;
}

export async function checkPackageOwnership(root) {
  const absoluteRoot = path.resolve(root);
  const findings = [];
  let rootManifest;
  try {
    rootManifest = await readJson(path.join(absoluteRoot, "package.json"));
  } catch (error) {
    return {
      packages: 0,
      findings: ["cannot read root package.json: " + error.message],
    };
  }
  const workspaces = Array.isArray(rootManifest.workspaces)
    ? rootManifest.workspaces
    : (rootManifest.workspaces?.packages ?? []);
  const manifests = [];
  for (const owner of ["apps", "packages"]) {
    let entries;
    try {
      entries = await readdir(path.join(absoluteRoot, owner), {
        withFileTypes: true,
      });
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const directory = owner + "/" + entry.name;
      try {
        const manifest = await readJson(
          path.join(absoluteRoot, directory, "package.json"),
        );
        manifests.push({ directory, manifest });
      } catch (error) {
        if (error.code !== "ENOENT")
          findings.push(
            directory + "/package.json: invalid manifest: " + error.message,
          );
      }
    }
  }

  const owners = new Map();
  for (const { directory, manifest } of manifests) {
    const file = directory + "/package.json";
    const expected = "@pei/" + path.posix.basename(directory);
    if (!workspaces.some((pattern) => matchesWorkspace(pattern, directory)))
      findings.push(file + ": not covered by root workspace patterns");
    if (manifest.name !== expected)
      findings.push(file + ": expected package name " + expected);
    if (manifest.private !== true)
      findings.push(file + ": workspace package must be private");
    if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(manifest.version ?? ""))
      findings.push(file + ": version must be semantic version");
    if (manifest.name && owners.has(manifest.name))
      findings.push(
        file +
          ": duplicate package name also owned by " +
          owners.get(manifest.name),
      );
    else if (manifest.name) owners.set(manifest.name, directory);

    for (const field of ["main", "module", "types", "typings"]) {
      const target = manifest[field];
      if (
        target !== undefined &&
        (typeof target !== "string" ||
          !target.startsWith("./") ||
          target.split("/").includes(".."))
      ) {
        findings.push(file + ": " + field + " escapes the package boundary");
      }
    }
    for (const target of collectExports(manifest.exports)) {
      if (!target.startsWith("./") || target.split("/").includes(".."))
        findings.push(
          file + ": export target escapes package boundary: " + target,
        );
    }
  }

  for (const { directory, manifest } of manifests) {
    for (const field of [
      "dependencies",
      "devDependencies",
      "peerDependencies",
      "optionalDependencies",
    ]) {
      for (const dependency of Object.keys(manifest[field] ?? {})) {
        if (dependency.startsWith("@pei/") && !owners.has(dependency)) {
          findings.push(
            directory +
              "/package.json: " +
              field +
              " references unowned package " +
              dependency,
          );
        }
      }
    }
  }
  for (const pattern of workspaces) {
    if (
      typeof pattern !== "string" ||
      !/^(?:apps|packages)\/\*$/.test(pattern)
    ) {
      findings.push("unsupported workspace pattern: " + pattern);
    }
  }
  return { packages: manifests.length, findings };
}

async function main() {
  const result = await checkPackageOwnership(process.argv[2] ?? process.cwd());
  if (result.findings.length === 0)
    console.log(
      "Workspace ownership checks passed (" + result.packages + " packages).",
    );
  else {
    console.error(
      "Workspace ownership checks failed (" +
        result.findings.length +
        " findings):",
    );
    result.findings.forEach((finding) => console.error("- " + finding));
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
)
  await main();
