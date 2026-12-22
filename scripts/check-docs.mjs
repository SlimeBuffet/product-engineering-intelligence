import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const REQUIRED_DOCUMENTS = [
  "README.md",
  "CONTRIBUTING.md",
  "docs/README.md",
  "docs/00-MASTER-ARCHITECTURE.md",
  "docs/05-IMPLEMENTATION-ROADMAP.md",
  "docs/06-SECURITY-GOVERNANCE.md",
  "docs/DEVELOPMENT.md",
  "docs/ENGINEERING-STANDARDS.md",
  "docs/adr/README.md",
  "docs/adr/ADR-TEMPLATE.md",
  "docs/08-ADR-0001-INITIAL-TECHNICAL-BASELINE.md",
];

const IGNORED = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".next",
  ".turbo",
]);

async function markdownFiles(root, directory = "", result = []) {
  const current = path.join(root, directory);
  let entries;
  try {
    entries = await readdir(current, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return result;
    throw error;
  }
  for (const entry of entries) {
    if (entry.isDirectory() && !IGNORED.has(entry.name)) {
      await markdownFiles(root, path.join(directory, entry.name), result);
    } else if (entry.isFile() && /\.mdx?$/i.test(entry.name)) {
      result.push(
        path.posix.join(directory.split(path.sep).join("/"), entry.name),
      );
    }
  }
  return result.sort();
}

function visibleLines(source) {
  let fence = null;
  return source.split(/\r?\n/).map((line) => {
    const marker = line.match(/^\s{0,3}(\x60{3,}|~{3,})/);
    if (!fence && marker) {
      fence = { char: marker[1][0], length: marker[1].length };
      return "";
    }
    if (fence) {
      const closing = new RegExp(
        "^\s{0,3}" + fence.char + "{" + fence.length + ",}\s*$",
      );
      if (closing.test(line)) fence = null;
      return "";
    }
    return line;
  });
}

export function extractMarkdownLinks(source) {
  const links = [];
  const inline = /!?\[[^\]\n]*\]\(\s*(<[^>]+>|[^)\s]+)(?:\s+[^)]*)?\s*\)/g;
  const reference = /^\s{0,3}\[[^\]]+\]:\s*(<[^>]+>|[^\s]+)(?:\s+.*)?$/g;
  visibleLines(source).forEach((line, index) => {
    for (const match of line.matchAll(inline)) {
      links.push({
        target: match[1].startsWith("<") ? match[1].slice(1, -1) : match[1],
        line: index + 1,
      });
    }
    for (const match of line.matchAll(reference)) {
      links.push({
        target: match[1].startsWith("<") ? match[1].slice(1, -1) : match[1],
        line: index + 1,
      });
    }
  });
  return links;
}

export function headingAnchors(source) {
  const anchors = new Set();
  const counts = new Map();
  const tick = String.fromCharCode(96);
  const codeSpan = new RegExp(tick + "([^" + tick + "]+)" + tick, "g");
  for (const line of visibleLines(source)) {
    const match = line.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
    if (!match) continue;
    const title = match[1]
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(codeSpan, "$1")
      .replace(/<[^>]*>/g, "")
      .replace(/[!*_~]/g, "")
      .trim()
      .toLowerCase();
    const base = title
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-");
    const count = counts.get(base) ?? 0;
    counts.set(base, count + 1);
    anchors.add(count === 0 ? base : base + "-" + count);
  }
  for (const match of source.matchAll(/\b(?:id|name)=["']([^"']+)["']/gi))
    anchors.add(match[1]);
  return anchors;
}

function insideRoot(root, target) {
  const relative = path.relative(root, target);
  return (
    relative === "" ||
    (relative !== ".." &&
      !relative.startsWith(".." + path.sep) &&
      !path.isAbsolute(relative))
  );
}

async function resolveTarget(root, sourceFile, rawTarget) {
  const hash = rawTarget.indexOf("#");
  const pathPart = (hash < 0 ? rawTarget : rawTarget.slice(0, hash)).split(
    "?",
  )[0];
  let fragment = hash < 0 ? "" : rawTarget.slice(hash + 1);
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathPart);
    fragment = decodeURIComponent(fragment);
  } catch {
    return { error: "invalid URL encoding" };
  }
  const target = decodedPath
    ? path.resolve(
        decodedPath.startsWith("/")
          ? path.join(root, decodedPath.slice(1))
          : path.resolve(root, path.dirname(sourceFile), decodedPath),
      )
    : path.resolve(root, sourceFile);
  if (!insideRoot(root, target))
    return { error: "target escapes repository root" };

  let info;
  try {
    info = await stat(target);
  } catch {
    return { error: "target does not exist" };
  }
  if (info.isDirectory()) {
    for (const name of ["README.md", "index.md", "README.mdx", "index.mdx"]) {
      const candidate = path.join(target, name);
      try {
        if ((await stat(candidate)).isFile())
          return { path: candidate, fragment };
      } catch {
        // Continue through the conventional index names.
      }
    }
    return fragment
      ? { error: "directory fragment needs a Markdown index" }
      : { path: target, fragment: "" };
  }
  if (!info.isFile()) return { error: "target is not a file" };
  return { path: target, fragment };
}

export async function checkMarkdownLinks(root) {
  const absoluteRoot = path.resolve(root);
  const files = await markdownFiles(absoluteRoot);
  const cache = new Map();
  const findings = [];
  let checkedLinks = 0;
  for (const file of files) {
    const source = await readFile(path.join(absoluteRoot, file), "utf8");
    for (const link of extractMarkdownLinks(source)) {
      const target = link.target.trim();
      if (!target || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(target)) continue;
      checkedLinks += 1;
      const resolved = await resolveTarget(absoluteRoot, file, target);
      if (resolved.error) {
        findings.push(
          file + ":" + link.line + " -> " + target + ": " + resolved.error,
        );
        continue;
      }
      if (!resolved.fragment || !/\.mdx?$/i.test(resolved.path)) continue;
      let anchors = cache.get(resolved.path);
      if (!anchors) {
        anchors = headingAnchors(await readFile(resolved.path, "utf8"));
        cache.set(resolved.path, anchors);
      }
      if (!anchors.has(resolved.fragment)) {
        findings.push(
          file + ":" + link.line + " -> " + target + ": fragment not found",
        );
      }
    }
  }
  return { files: files.length, links: checkedLinks, findings };
}

export async function checkAdrStandards(root, files) {
  const findings = [];
  const adrs = files.filter((file) =>
    /^ADR-\d+.*\.md$/i.test(path.basename(file)),
  );
  const seenNumbers = new Map();
  for (const file of adrs) {
    const filename = path.basename(file);
    const source = await readFile(path.join(root, file), "utf8");
    const filenameMatch = filename.match(/^ADR-(\d+)/i);
    if (filenameMatch) {
      const numericId = Number(filenameMatch[1]);
      const adrId = "ADR-" + String(numericId).padStart(4, "0");
      if (!/^ADR-\d{4}-.+\.md$/i.test(filename)) {
        findings.push(
          file + ": ADR filename must use the format ADR-####-slug.md",
        );
      }
      const previous = seenNumbers.get(numericId);
      if (previous) {
        findings.push(
          "duplicate ADR number " + adrId + ": " + previous + " and " + file,
        );
      } else {
        seenNumbers.set(numericId, file);
      }
      const headingMatch = source.match(/^#\s+(ADR-\d{4})\b/im);
      if (!headingMatch || headingMatch[1].toUpperCase() !== adrId) {
        findings.push(
          file + ": ADR heading must use the filename identifier " + adrId,
        );
      }
    }
    const metadata = [
      ["Status", /^-\s*Status:\s*.+$/im],
      ["Date", /^-\s*Date:\s*\d{4}-\d{2}-\d{2}\s*$/im],
      ["Decision owners", /^-\s*Decision owners:\s*.+$/im],
      ["Scope", /^-\s*Scope:\s*.+$/im],
    ];
    for (const [name, pattern] of metadata)
      if (!pattern.test(source))
        findings.push(file + ": missing ADR metadata: " + name);
    if (
      !/^-\s*Status:\s*(?:Proposed|Accepted|Deprecated|Superseded)\b/im.test(
        source,
      )
    ) {
      findings.push(file + ": invalid ADR status");
    }
    const sections = [
      ["Context", /^##\s+Context\s*$/im],
      ["Decision", /^##\s+Decision(?:\s+proposal)?\s*$/im],
      ["Alternatives considered", /^##\s+Alternatives considered\s*$/im],
      ["Consequences", /^##\s+Consequences\s*$/im],
      [
        "Evidence or validation",
        /^##\s+(?:Evidence[^\n]*|Sources|Validation[^\n]*|Implementation evidence|Required validation spikes)\s*$/im,
      ],
    ];
    for (const [name, pattern] of sections)
      if (!pattern.test(source))
        findings.push(file + ": missing ADR section: " + name);
  }
  return { adrCount: adrs.length, findings };
}

export async function checkAdrIndex(root, files) {
  const indexFile = "docs/adr/README.md";
  const findings = [];
  const adrs = files.filter((file) =>
    /^ADR-\d+.*\.md$/i.test(path.basename(file)),
  );

  if (!files.includes(indexFile)) {
    return {
      findings: ["required ADR index missing: " + indexFile],
    };
  }

  const source = await readFile(path.join(root, indexFile), "utf8");
  const indexed = new Set();
  for (const link of extractMarkdownLinks(source)) {
    const target = link.target.trim();
    if (!target || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(target)) continue;
    const resolved = await resolveTarget(root, indexFile, target);
    if (resolved.error || !resolved.path) continue;
    const relative = path
      .relative(root, resolved.path)
      .split(path.sep)
      .join("/");
    indexed.add(relative);
  }

  for (const adr of adrs) {
    if (!indexed.has(adr)) {
      findings.push(indexFile + ": ADR is missing from the index: " + adr);
    }
  }

  return { findings };
}

export async function checkDocs(root) {
  const absoluteRoot = path.resolve(root);
  const links = await checkMarkdownLinks(absoluteRoot);
  const files = await markdownFiles(absoluteRoot);
  const adrs = await checkAdrStandards(absoluteRoot, files);
  const adrIndex = await checkAdrIndex(absoluteRoot, files);
  const findings = [...links.findings, ...adrs.findings, ...adrIndex.findings];
  for (const required of REQUIRED_DOCUMENTS) {
    try {
      if (!(await stat(path.join(absoluteRoot, required))).isFile())
        findings.push("required document missing: " + required);
    } catch {
      findings.push("required document missing: " + required);
    }
  }
  return {
    ok: findings.length === 0,
    fileCount: links.files,
    linkCount: links.links,
    adrCount: adrs.adrCount,
    findings,
  };
}

async function main() {
  const result = await checkDocs(process.argv[2] ?? process.cwd());
  if (result.ok) {
    console.log(
      "Documentation checks passed (" +
        result.fileCount +
        " Markdown files, " +
        result.linkCount +
        " internal links, " +
        result.adrCount +
        " ADRs).",
    );
  } else {
    console.error(
      "Documentation checks failed (" + result.findings.length + " findings):",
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
