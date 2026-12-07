import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import {
  forgetSavedBuild,
  lockWorkDir,
  readSavedBuild,
  saveBuild,
} from '../savedBuild.ts';

const workDir = mkdtempSync(join(tmpdir(), 'gt-runtime-bench-saved-'));
afterAll(() => rmSync(workDir, { recursive: true, force: true }));

it('refuses to measure apps that no completed build in the work dir holds', () => {
  const ref = { label: 'abc1234', root: '/repo', tarballs: {} };
  saveBuild(workDir, {
    refs: { base: { ...ref, name: 'base' }, head: { ...ref, name: 'head' } },
    benchmarks: ['t-rsc'],
    unavailable: {},
  });
  expect(() => readSavedBuild(workDir, ['t-rsc', 'middleware'])).toThrow(
    'has no middleware'
  );
  forgetSavedBuild(workDir);
  expect(() => readSavedBuild(workDir, ['t-rsc'])).toThrow(
    'holds no completed build'
  );
});

it('lets only one run hold a work dir at a time', async () => {
  const release = await lockWorkDir(workDir);
  await expect(lockWorkDir(workDir)).rejects.toThrow('is using');
  await release();
  await (
    await lockWorkDir(workDir)
  )();
});
