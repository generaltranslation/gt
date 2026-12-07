import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildApp, nodeProgramPath, type BuiltApp } from './harness/app.ts';
import { log, section } from './harness/exec.ts';
import {
  measurePage,
  measureNode,
  startAll,
  startServer,
  stopServer,
  type MeasureSettings,
  type Server,
} from './harness/measure.ts';
import {
  checkoutRef,
  prepareRef,
  removeCheckout,
  resolveCommit,
  resolveMergeBase,
  type PreparedRef,
} from './harness/refs.ts';
import { renderMarkdown, summarize } from './harness/report.ts';
import {
  forgetSavedBuild,
  lockWorkDir,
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
    port: { type: 'string' },
    head: { type: 'string' },
    'keep-checkouts': { type: 'boolean', default: false },
  },
});

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const workDir = resolve(
  options['work-dir'] ??
    join(
      process.env.RUNNER_TEMP ?? tmpdir(),
      `gt-runtime-bench-${createHash('sha256').update(repoRoot).digest('hex').slice(0, 8)}`
    )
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
const headRoot = join(workDir, 'head-src');
const ports: Record<RefName, number | undefined> = options.port
  ? { base: Number(options.port), head: Number(options.port) + 1 }
  : { base: undefined, head: undefined };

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
  const headSha = options.head && resolveCommit(repoRoot, options.head);
  if (headSha) {
    log(`Head: ${options.head}, ${headSha}`);
    checkoutRef(repoRoot, headSha, headRoot);
  }
  const baseSha = resolveMergeBase(repoRoot, options.base, headSha || 'HEAD');
  log(`Base: merge base of ${options.base} and the head, ${baseSha}`);
  checkoutRef(repoRoot, baseSha, baseRoot);
  const turboCacheDir = join(workDir, 'turbo-cache');
  return {
    head: prepareRef({
      name: 'head',
      root: headSha ? headRoot : repoRoot,
      workDir,
      turboCacheDir,
      install: Boolean(headSha) || options['install-head'],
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
    if (!options['keep-checkouts']) {
      removeCheckout(repoRoot, baseRoot);
      removeCheckout(repoRoot, headRoot);
    }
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
      const [base, head] = await startAll(
        [
          () => startServer(apps.base, ports.base),
          () => startServer(apps.head, ports.head),
        ],
        stopServer
      );
      const servers: Record<RefName, Server> = { base, head };
      try {
        for (const result of httpResults) {
          if (result.error || result.measure.kind !== 'http') continue;
          const measure = result.measure;
          try {
            result.rounds.push(
              await measurePage(servers, measure, settings, round === 0)
            );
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
  process.once('exit', lockWorkDir(workDir));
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
