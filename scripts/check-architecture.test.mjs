import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { checkArchitecture } from './check-architecture.mjs';

async function withFixture(run) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'pei-architecture-'));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function source(root, relativePath, content) {
  const fullPath = path.join(root, relativePath);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, content, 'utf8');
}

test('allows an inward dependency from domain to contracts', async () => {
  await withFixture(async (root) => {
    await source(root, 'packages/domain/src/project.ts', `import type { ProjectId } from '@pei/contracts';\nexport type Project = ProjectId;`);
    const result = await checkArchitecture(root);
    assert.equal(result.ok, true, result.findings.join('\n'));
    assert.deepEqual(result.graph.domain, ['contracts']);
  });
});

test('rejects domain imports from infrastructure packages', async () => {
  await withFixture(async (root) => {
    await source(root, 'packages/domain/src/project.ts', `import { db } from '@pei/database';\nexport const project = db;`);
    const result = await checkArchitecture(root);
    assert.equal(result.ok, false);
    assert.match(result.findings.join('\n'), /domain may not depend on database/);
  });
});

test('rejects framework and vendor imports from the domain layer', async () => {
  await withFixture(async (root) => {
    await source(root, 'packages/domain/src/project.ts', `import Fastify from 'fastify';\nexport const server = Fastify;`);
    const result = await checkArchitecture(root);
    assert.equal(result.ok, false);
    assert.match(result.findings.join('\n'), /framework\/vendor dependency "fastify"/);
  });
});

test('rejects relative imports that cross a package boundary', async () => {
  await withFixture(async (root) => {
    await source(root, 'packages/domain/src/project.ts', `import { ProjectId } from '../../contracts/src/project.js';\nexport const id = ProjectId;`);
    const result = await checkArchitecture(root);
    assert.equal(result.ok, false);
    assert.match(result.findings.join('\n'), /relative import crosses module boundary/);
  });
});

test('rejects unknown workspace package names', async () => {
  await withFixture(async (root) => {
    await source(root, 'apps/api/src/server.ts', `import { x } from '@pei/not-a-package';\nexport { x };`);
    const result = await checkArchitecture(root);
    assert.equal(result.ok, false);
    assert.match(result.findings.join('\n'), /unknown workspace package/);
  });
});

test('detects circular workspace dependencies', async () => {
  await withFixture(async (root) => {
    await source(root, 'packages/contracts/src/project.ts', `import type { Project } from '@pei/domain';\nexport type ProjectRef = Project;`);
    await source(root, 'packages/domain/src/project.ts', `import type { ProjectId } from '@pei/contracts';\nexport type Project = ProjectId;`);
    const result = await checkArchitecture(root);
    assert.equal(result.ok, false);
    assert.match(result.findings.join('\n'), /Circular workspace dependency: contracts -> domain -> contracts/);
  });
});
