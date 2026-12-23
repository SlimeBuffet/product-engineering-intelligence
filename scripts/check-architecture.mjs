import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const MODULES = Object.freeze([
  { name: 'contracts', directory: 'packages/contracts', allowed: [] },
  { name: 'domain', directory: 'packages/domain', allowed: ['contracts'] },
  { name: 'observability', directory: 'packages/observability', allowed: [] },
  { name: 'auth', directory: 'packages/auth', allowed: [] },
  { name: 'database', directory: 'packages/database', allowed: ['contracts', 'domain', 'observability'] },
  { name: 'ai-providers', directory: 'packages/ai-providers', allowed: ['contracts', 'observability'] },
  { name: 'agent-gateway', directory: 'packages/agent-gateway', allowed: ['contracts', 'observability'] },
  { name: 'web', directory: 'apps/web', allowed: ['contracts'] },
  {
    name: 'api', directory: 'apps/api',
    allowed: ['contracts', 'domain', 'database', 'observability', 'auth', 'ai-providers', 'agent-gateway'],
  },
  { name: 'cli', directory: 'apps/cli', allowed: ['contracts', 'domain', 'ai-providers'] },
  {
    name: 'worker', directory: 'apps/worker',
    allowed: ['contracts', 'domain', 'database', 'observability', 'ai-providers', 'agent-gateway'],
  },
]);

const SOURCE_EXTENSIONS = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts']);
const IGNORED_DIRECTORIES = new Set([
  '.git', 'node_modules', '.next', 'dist', 'build', 'coverage', '.turbo', '.cache',
]);
const DOMAIN_FORBIDDEN_EXTERNALS = [
  'next', 'react', 'react-dom', 'fastify', 'drizzle-orm', 'pg', 'postgres',
  '@fastify/', '@ai-sdk/', 'ai', 'openai', '@anthropic-ai/sdk', '@google/generative-ai',
];

function toPosix(value) {
  return value.split(path.sep).join('/');
}

function extractImports(source) {
  const imports = new Set();
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s*)?["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];

  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) imports.add(match[1]);
  }
  return [...imports];
}

async function walkSources(root, directory, files = []) {
  let entries;
  try {
    entries = await readdir(path.join(root, directory), { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return files;
    throw error;
  }

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!IGNORED_DIRECTORIES.has(entry.name)) {
        await walkSources(root, path.posix.join(directory, entry.name), files);
      }
      continue;
    }

    if (entry.isFile() && SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
      files.push(path.posix.join(directory, entry.name));
    }
  }
  return files;
}

function resolveRelativeImport(sourceFile, specifier) {
  return path.posix.normalize(path.posix.join(path.posix.dirname(sourceFile), specifier));
}

function detectCycles(graph) {
  const findings = [];
  const visited = new Set();
  const active = new Set();
  const stack = [];

  function visit(node) {
    if (active.has(node)) {
      const start = stack.indexOf(node);
      const cycle = [...stack.slice(start), node];
      findings.push(`Circular workspace dependency: ${cycle.join(' -> ')}`);
      return;
    }
    if (visited.has(node)) return;

    visited.add(node);
    active.add(node);
    stack.push(node);
    for (const dependency of graph.get(node) ?? []) visit(dependency);
    stack.pop();
    active.delete(node);
  }

  for (const node of graph.keys()) visit(node);
  return findings;
}

/**
 * Check workspace package boundaries without third-party dependencies.
 * Import extraction currently covers common static/dynamic imports and require forms.
 * Upgrade to AST parsing after the TypeScript workspace has been bootstrapped.
 */
export async function checkArchitecture(root, modules = MODULES) {
  const findings = [];
  const graph = new Map(modules.map(({ name }) => [name, new Set()]));
  const sourceFiles = [];

  for (const module of modules) {
    const files = await walkSources(root, module.directory);
    for (const file of files) sourceFiles.push({ file, module });
  }

  for (const { file, module } of sourceFiles) {
    let source;
    try {
      source = await readFile(path.join(root, file), 'utf8');
    } catch (error) {
      findings.push(`Unable to read ${file}: ${error.message}`);
      continue;
    }

    for (const specifier of extractImports(source)) {
      if (specifier.startsWith('@pei/')) {
        const dependencyName = specifier.slice('@pei/'.length).split('/')[0];
        const dependency = modules.find(({ name }) => name === dependencyName);
        if (!dependency) {
          findings.push(`${file}: references unknown workspace package "${specifier}"`);
          continue;
        }
        if (dependencyName === module.name) continue;
        graph.get(module.name)?.add(dependencyName);
        if (!module.allowed.includes(dependencyName)) {
          findings.push(`${file}: ${module.name} may not depend on ${dependencyName} (${specifier})`);
        }
        continue;
      }

      if (specifier.startsWith('.')) {
        const resolved = resolveRelativeImport(file, specifier);
        const destination = modules.find(({ directory }) =>
          resolved === directory || resolved.startsWith(`${directory}/`)
        );
        if (destination && destination.name !== module.name) {
          findings.push(
            `${file}: relative import crosses module boundary into ${destination.name}; use its public @pei/${destination.name} entry point`,
          );
        }
        continue;
      }

      if (module.name === 'contracts' || module.name === 'domain') {
        if (DOMAIN_FORBIDDEN_EXTERNALS.some((prefix) =>
          specifier === prefix || specifier.startsWith(prefix)
        )) {
          findings.push(`${file}: framework/vendor dependency "${specifier}" is forbidden in ${module.name}`);
        }
      }
    }
  }

  for (const cycleFinding of detectCycles(graph)) findings.push(cycleFinding);
  return {
    ok: findings.length === 0,
    checkedFiles: sourceFiles.length,
    findings,
    graph: Object.fromEntries([...graph].map(([name, dependencies]) => [name, [...dependencies].sort()])),
  };
}

async function main() {
  const root = path.resolve(process.argv[2] ?? process.cwd());
  const result = await checkArchitecture(root);
  if (result.ok) {
    console.log(`Architecture boundaries passed (${result.checkedFiles} source files checked).`);
    return;
  }

  console.error(`Architecture boundary violations (${result.findings.length}):`);
  for (const finding of result.findings) console.error(`- ${finding}`);
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
