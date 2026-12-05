import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildApp, nodeProgramPath, type BuiltApp } from './harness/app.ts';
import { log, section } from './harness/exec.ts';
import {
  checkPage,
  measureHttp,
  measureNode,
  startAll,
  startServer,
  stopServer,
  warmUp,
  type MeasureSettings,
  type Server,
} from './harness/measure.ts';
import {
  checkoutBase,
  prepareRef,
  removeBaseCheckout,
  resolveMergeBase,
  type PreparedRef,
} from './harness/refs.ts';
import { renderMarkdown, summarize } from './harness/report.ts';
import {
  forgetSavedBuild,
  readSavedBuild,
  saveBuild,
} from './harness/savedBuild.ts';
import { loadBenchmarks } from './harness/scenarios.ts';
import type { MeasureResult, RefName } from './harness/types.ts';

const { values: options } = parseArgs({
  options: {
    base: { type: 'string', default: 'origin/samsara' },
    rounds: { type: 'string', default: '5' },
    pairs: { type: 'string', default: '30' },
    warmup: { type: 'string', default: '20' },
    'node-samples': { type: 'string', default: '25' },
    threshold: { type: 'string', default: '10' },
    only: { type: 'string' },
    'work-dir': { type: 'string' },
    out: { type: 'string' },
    'install-head': { type: 'boolean', default: false },
    'skip-build': { type: 'boolean', default: false },
    port: { type: 'string', default: '3901' },
    'keep-base': { type: 'boolean', default: false },
  },
});

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const workDir = resolve(
  options['work-dir'] ??
    join(process.env.RUNNER_TEMP ?? tmpdir(), 'gt-runtime-bench')
);
const outDir = resolve(options.out ?? join(workDir, 'results'));
const rounds = Number(options.rounds);
const threshold = Number(options.threshold);
const settings: MeasureSettings = {
  httpPairs: Number(options.pairs),
  httpWarmup: Number(options.warmup),
  nodeSamples: Number(options['node-samples']),
};
const benchmarks = await loadBenchmarks(options.only?.split(','));
const baseRoot = join(workDir, 'base-src');
const ports: Record<RefName, number> = {
  base: Number(options.port),
  head: Number(options.port) + 1,
};

function storedApp(ref: PreparedRef): BuiltApp {
  const dir = join(workDir, ref.name, 'app');
  const nodePrograms: Record<string, string> = {};
  for (const benchmark of benchmarks) {
    for (const measure of benchmark.measures) {
      if (measure.kind === 'node') {
        nodePrograms[measure.entry] = join(dir, nodeProgramPath(measure));
      }
    }
  }
  return { ref, dir, nodePrograms };
}

function prepareRefs(): Record<RefName, PreparedRef> {
  const baseSha = resolveMergeBase(repoRoot, options.base);
  log(`Base: merge base of ${options.base} and HEAD, ${baseSha}`);
  checkoutBase(repoRoot, baseSha, baseRoot);
  const turboCacheDir = join(workDir, 'turbo-cache');
  return {
    head: prepareRef({
      name: 'head',
      root: repoRoot,
      workDir,
      turboCacheDir,
      install: options['install-head'],
    }),
    base: prepareRef({
      name: 'base',
      root: baseRoot,
      workDir,
      turboCacheDir,
      install: true,
    }),
  };
}

function prepare(): Record<RefName, BuiltApp> {
  mkdirSync(workDir, { recursive: true });
  forgetSavedBuild(workDir);
  try {
    const refs = prepareRefs();
    const apps = {
      head: buildApp(refs.head, benchmarks, workDir),
      base: buildApp(refs.base, benchmarks, workDir),
    };
    saveBuild(workDir, {
      refs,
      benchmarks: benchmarks.map((benchmark) => benchmark.id),
    });
    return apps;
  } finally {
    if (!options['keep-base']) removeBaseCheckout(repoRoot, baseRoot);
  }
}

async function measureAll(
  apps: Record<RefName, BuiltApp>
): Promise<MeasureResult[]> {
  const results: MeasureResult[] = benchmarks.flatMap((benchmark) =>
    benchmark.measures.map((measure) => ({
      benchmarkId: benchmark.id,
      measure,
      rounds: [],
    }))
  );
  const httpResults = results.filter(
    (result) => result.measure.kind === 'http'
  );
  for (let round = 0; round < rounds; round++) {
    section(`Round ${round + 1} of ${rounds}`);
    if (httpResults.length > 0) {
      const readyPath =
        httpResults[0].measure.kind === 'http'
          ? httpResults[0].measure.path
          : '/';
      const [base, head] = await startAll(
        [
          () => startServer(apps.base, ports.base, readyPath),
          () => startServer(apps.head, ports.head, readyPath),
        ],
        stopServer
      );
      const servers: Record<RefName, Server> = { base, head };
      try {
        for (const result of httpResults) {
          if (result.error || result.measure.kind !== 'http') continue;
          const measure = result.measure;
          try {
            if (round === 0) {
              await checkPage(servers.base, measure);
              await checkPage(servers.head, measure);
            }
            await warmUp(Object.values(servers), measure, settings);
            result.rounds.push(await measureHttp(servers, measure, settings));
            log(`  ${result.benchmarkId} › ${measure.label}`);
          } catch (error) {
            result.error =
              error instanceof Error ? error.message : String(error);
            log(`  ${result.benchmarkId} › ${measure.label}: ${result.error}`);
          }
        }
      } finally {
        await stopServer(servers.base);
        await stopServer(servers.head);
      }
    }
    const order: RefName[] = round % 2 ? ['head', 'base'] : ['base', 'head'];
    for (const result of results) {
      if (result.error || result.measure.kind !== 'node') continue;
      const measure = result.measure;
      try {
        const samples: Record<RefName, number[]> = { base: [], head: [] };
        for (const ref of order) {
          samples[ref] = await measureNode(apps[ref], measure, settings);
        }
        result.rounds.push(samples);
        log(`  ${result.benchmarkId} › ${measure.label}`);
      } catch (error) {
        result.error = error instanceof Error ? error.message : String(error);
        log(`  ${result.benchmarkId} › ${measure.label}: ${result.error}`);
      }
    }
  }
  return results;
}

async function main(): Promise<void> {
  const started = Date.now();
  const saved = options['skip-build']
    ? readSavedBuild(
        workDir,
        benchmarks.map((benchmark) => benchmark.id)
      )
    : undefined;
  const apps = saved
    ? { base: storedApp(saved.refs.base), head: storedApp(saved.refs.head) }
    : prepare();
  const results = await measureAll(apps);
  const summaries = summarize(benchmarks, results);
  const markdown = renderMarkdown(summaries, {
    base: apps.base.ref.label,
    head: apps.head.ref.label,
    rounds,
    threshold,
    durationMs: Date.now() - started,
  });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'report.md'), markdown);
  writeFileSync(
    join(outDir, 'results.json'),
    JSON.stringify({ summaries, settings, rounds }, null, 2)
  );
  process.stdout.write(markdown);
  log(`\nWrote ${join(outDir, 'report.md')}`);
}

await main();
