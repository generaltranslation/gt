import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it, vi } from 'vitest';
import { buildApp, buildApps, type BuiltApp } from '../app.ts';
import type { PreparedRef } from '../refs.ts';
import type { Benchmark } from '../types.ts';

vi.mock('../exec.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../exec.ts')>()),
  run: (command: string, args: string[], { cwd }: { cwd: string }) => {
    const line = [command, ...args].join(' ');
    if (line.endsWith(' generate')) {
      mkdirSync(join(cwd, 'public', '_gt'), { recursive: true });
      writeFileSync(join(cwd, 'public', '_gt', 'fr.json'), '{}');
    }
    if (line.includes('next build')) throw new Error('next build failed');
    return '';
  },
}));

const workDir = mkdtempSync(join(tmpdir(), 'gt-runtime-bench-app-'));
afterAll(() => rmSync(workDir, { recursive: true, force: true }));

it('builds both apps from the benchmarks both refs build, with a reason for the rest', () => {
  const builds: string[] = [];
  const { apps, unavailable } = buildApps(
    {
      head: { name: 'head' } as PreparedRef,
      base: { name: 'base' } as PreparedRef,
    },
    [{ id: 'a' }, { id: 'b' }] as Benchmark[],
    (ref, benchmarks) => {
      const ids = benchmarks.map((benchmark) => benchmark.id).join(',');
      if (ref.name === 'base' && ids.includes('b')) {
        throw Object.assign(new Error('Command failed: next build'), {
          stderr:
            "Creating an optimized build\nModule not found: Error: Can't resolve 'useNewApi'\n",
        });
      }
      builds.push(`${ref.name}:${ids}`);
      return { ref } as BuiltApp;
    }
  );
  expect(unavailable).toEqual({
    b: "base failed to build: Module not found: Error: Can't resolve 'useNewApi'",
  });
  expect(apps?.base.ref.name).toBe('base');
  expect(builds).toEqual(['head:a,b', 'base:a', 'base:a', 'head:a']);
});

it('builds an app of node programs without a Next build', () => {
  const app = buildApp(
    { name: 'base', label: 'abc1234', root: '/repo', tarballs: {} },
    [
      {
        id: 't-m',
        title: 't / m',
        order: 1,
        files: () => ({}),
        measures: [
          {
            kind: 'node',
            label: 't',
            entry: 'node/t-m/t.ts',
            operations: 1,
            operation: 'message',
          },
        ],
      },
    ],
    workDir
  );
  expect(Object.keys(app.nodePrograms)).toEqual(['node/t-m/t.ts']);
});
