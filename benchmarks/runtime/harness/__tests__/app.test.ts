import { expect, it } from 'vitest';
import { buildApps, type BuiltApp } from '../app.ts';
import type { PreparedRef } from '../refs.ts';
import type { Benchmark } from '../types.ts';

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
