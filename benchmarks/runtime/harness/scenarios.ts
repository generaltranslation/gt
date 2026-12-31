import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { selectBenchmarkIds } from './options.ts';
import type { Benchmark } from './types.ts';

const scenariosDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'scenarios'
);

/** Imports `scenarios/<id>.ts` for each benchmark id, or every scenario when `only` is left out. */
export async function loadBenchmarks(only?: string[]): Promise<Benchmark[]> {
  const ids = selectBenchmarkIds(
    readdirSync(scenariosDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
      .map((entry) => entry.name.slice(0, -'.ts'.length)),
    only
  );
  const benchmarks = await Promise.all(
    ids.map(async (id) => {
      const module = (await import(
        pathToFileURL(join(scenariosDir, `${id}.ts`)).href
      )) as { benchmark: Benchmark };
      if (module.benchmark?.id !== id) {
        throw new Error(
          `scenarios/${id}.ts must export a benchmark with id '${id}'`
        );
      }
      return module.benchmark;
    })
  );
  return benchmarks.sort((left, right) => left.order - right.order);
}
