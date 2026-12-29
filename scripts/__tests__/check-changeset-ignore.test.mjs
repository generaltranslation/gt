import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { run } from '../check-changeset-ignore.mjs';

const temporaryRoots = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    temporaryRoots
      .splice(0)
      .map((root) => rm(root, { recursive: true, force: true }))
  );
});

async function createRepository(ignore) {
  const repositoryRoot = await mkdtemp(
    path.join(tmpdir(), 'check-changeset-ignore-')
  );
  temporaryRoots.push(repositoryRoot);
  execFileSync('git', ['init', '-q'], { cwd: repositoryRoot });
  const files = {
    'package.json': {
      private: true,
      workspaces: ['packages/javascript/*', 'apps/**/*'],
    },
    '.changeset/config.json': { ignore },
    'packages/javascript/lib/package.json': { name: 'lib' },
    'apps/web/package.json': { name: 'web', private: true },
    'apps/group/deep/package.json': { name: 'deep', private: true },
    // Outside `workspaces`, so changesets never sees it.
    'benchmarks/run/package.json': { name: 'bench', private: true },
  };
  await Promise.all(
    Object.entries(files).map(async ([relativePath, contents]) => {
      const absolutePath = path.join(repositoryRoot, relativePath);
      await mkdir(path.dirname(absolutePath), { recursive: true });
      await writeFile(absolutePath, JSON.stringify(contents));
    })
  );
  return repositoryRoot;
}

test('passes when every private workspace package is ignored', async () => {
  const repositoryRoot = await createRepository(['web', 'deep']);
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

  expect(run(repositoryRoot)).toBe(0);
});

test('fails and lists the private workspace packages left out', async () => {
  const repositoryRoot = await createRepository(['web']);
  const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});

  expect(run(repositoryRoot)).toBe(1);
  expect(stderr.mock.calls.map(([line]) => line)).toEqual([
    'Changeset ignore validation failed: 1 private package(s) that a release would still version:',
    '- deep',
    'Add each one to "ignore" in .changeset/config.json.',
  ]);
});

test('skips a tracked manifest that is deleted and not yet staged', async () => {
  const repositoryRoot = await createRepository(['web', 'deep']);
  execFileSync('git', ['add', '-A'], { cwd: repositoryRoot });
  await rm(path.join(repositoryRoot, 'apps/web/package.json'));
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

  expect(run(repositoryRoot)).toBe(0);
});

test('reads an ignore entry as a glob, as changesets does', async () => {
  const repositoryRoot = await createRepository(['we*', 'deep']);
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

  expect(run(repositoryRoot)).toBe(0);
});
