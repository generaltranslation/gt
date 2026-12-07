import {
  mkdtempSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import type { Benchmark } from '../types.ts';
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
    measures: {},
  });
  expect(() =>
    readSavedBuild(workDir, [
      { id: 't-rsc' },
      { id: 'middleware' },
    ] as Benchmark[])
  ).toThrow('has no middleware');
  forgetSavedBuild(workDir);
  expect(() =>
    readSavedBuild(workDir, [{ id: 't-rsc' }] as Benchmark[])
  ).toThrow('holds no completed build');
});

it('lets only one run hold a work dir at a time', async () => {
  const release = await lockWorkDir(workDir);
  await expect(lockWorkDir(workDir)).rejects.toThrow('is using');
  await release();
  await (
    await lockWorkDir(workDir)
  )();
});

it('treats a symlink to a held work dir as the same work dir', async () => {
  const link = `${workDir}-link`;
  symlinkSync(workDir, link);
  const release = await lockWorkDir(workDir);
  try {
    await expect(lockWorkDir(link)).rejects.toThrow('is using');
  } finally {
    await release();
    unlinkSync(link);
  }
});

it('refuses to replay a build whose measures changed since', () => {
  const measure = {
    kind: 'node',
    label: 'mix',
    entry: 'node/mix/bench.ts',
    operations: 8,
    operation: 'request',
  } as const;
  const ref = { label: 'abc1234', root: '/repo', tarballs: {} };
  saveBuild(workDir, {
    refs: { base: { ...ref, name: 'base' }, head: { ...ref, name: 'head' } },
    benchmarks: ['mix'],
    unavailable: {},
    measures: { mix: [measure] },
  });
  expect(() =>
    readSavedBuild(workDir, [
      { id: 'mix', measures: [{ ...measure, operations: 300 }] },
    ] as unknown as Benchmark[])
  ).toThrow('mix changed since');
});

it('refuses a build record that an older harness saved, without crashing', () => {
  const ref = { label: 'abc1234', root: '/repo', tarballs: {} };
  writeFileSync(
    join(workDir, 'build.json'),
    JSON.stringify({
      refs: { base: { ...ref, name: 'base' }, head: { ...ref, name: 'head' } },
      benchmarks: ['t-rsc'],
    })
  );
  expect(() =>
    readSavedBuild(workDir, [{ id: 't-rsc' }] as Benchmark[])
  ).toThrow('saved by an older harness; run without --skip-build');
});

it('replays a build whose measures differ only in key order', () => {
  const ref = { label: 'abc1234', root: '/repo', tarballs: {} };
  saveBuild(workDir, {
    refs: { base: { ...ref, name: 'base' }, head: { ...ref, name: 'head' } },
    benchmarks: ['mix'],
    unavailable: {},
    measures: {
      mix: [
        {
          kind: 'node',
          label: 'mix',
          entry: 'node/mix/bench.ts',
          operations: 8,
          operation: 'request',
        },
      ],
    },
  });
  expect(
    readSavedBuild(workDir, [
      {
        id: 'mix',
        measures: [
          {
            operation: 'request',
            operations: 8,
            entry: 'node/mix/bench.ts',
            label: 'mix',
            kind: 'node',
          },
        ],
      },
    ] as unknown as Benchmark[]).benchmarks
  ).toEqual(['mix']);
});
