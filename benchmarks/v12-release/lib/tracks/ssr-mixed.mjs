import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { SSR_MIXED_TOTAL, generateMixedSsrPage } from '../generators.mjs';
import { MARKER, accentText } from '../pseudo.mjs';
import { buildSsrApp, runSsrSample } from '../ssr-runner.mjs';
import { median, percentile, round } from '../stats.mjs';

const CANARY_EN = 'Canary paragraph for the server render benchmark.';
const CANARY_FR = MARKER + accentText(CANARY_EN);

function measureImportOnlyMs(sidePkgDir) {
  const script = `
    import { performance } from 'node:perf_hooks';
    await import('react');
    await import('react-dom/server');
    const t0 = performance.now();
    await import('gt-react');
    process.stdout.write(String(performance.now() - t0));
  `;
  const out = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', script],
    {
      cwd: sidePkgDir,
      env: { ...process.env, NODE_ENV: 'production' },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    }
  );
  return Number(out.trim());
}

export async function runSsrMixedTrack(ctx) {
  const trackDir = path.join(ctx.workDir, 'ssr-mixed');
  const rounds = ctx.rounds;

  const built = {};
  for (const side of ['stable', 'v12']) {
    built[side] = await buildSsrApp({
      appDir: path.join(trackDir, side),
      side,
      sidePkgDir: side === 'v12' ? ctx.v12Dir : ctx.stableDir,
      pageSource: generateMixedSsrPage(side),
      renderProps: 'name="Ada" count={3}',
    });
  }

  const cfgs = [
    { key: 'nocompiler-fr', build: 'entryNoCompiler', locale: 'fr' },
    { key: 'nocompiler-en', build: 'entryNoCompiler', locale: 'en' },
    { key: 'compiler-fr', build: 'entryCompiler', locale: 'fr' },
    { key: 'compiler-en', build: 'entryCompiler', locale: 'en' },
  ];

  const warm = {
    stable: Object.fromEntries(cfgs.map((c) => [c.key, []])),
    v12: Object.fromEntries(cfgs.map((c) => [c.key, []])),
  };
  const first = {
    stable: Object.fromEntries(cfgs.map((c) => [c.key, []])),
    v12: Object.fromEntries(cfgs.map((c) => [c.key, []])),
  };
  const imports = { stable: [], v12: [] };

  for (let r = 0; r < rounds; r++) {
    const sides = r % 2 === 0 ? ['stable', 'v12'] : ['v12', 'stable'];
    const order = r % 2 === 0 ? cfgs : [...cfgs].reverse();
    for (const cfg of order) {
      for (const side of sides) {
        const res = runSsrSample({
          entryPath: built[side][cfg.build],
          catalogDir: built[side].catalogDir,
          locale: cfg.locale,
          warmup: 200,
          iters: 400,
          expectedMarkers: SSR_MIXED_TOTAL,
          expectedCanary: cfg.locale === 'fr' ? CANARY_FR : CANARY_EN,
        });
        warm[side][cfg.key].push(res.warmMedianMs);
        first[side][cfg.key].push(res.firstMs);
      }
    }
    for (const side of sides) {
      imports[side].push(
        measureImportOnlyMs(side === 'v12' ? ctx.v12Dir : ctx.stableDir)
      );
    }
  }

  const row = (store, label, key) => ({
    label,
    stable: round(median(store.stable[key]), 3),
    v12: round(median(store.v12[key]), 3),
    p90: {
      stable: round(percentile(store.stable[key], 90), 3),
      v12: round(percentile(store.v12[key], 90), 3),
    },
  });

  const stableImportMedian = round(median(imports.stable), 2);
  const v12ImportMedian = round(median(imports.v12), 2);
  const importDeltaMs = round(v12ImportMedian - stableImportMedian, 2);
  const importDeltaLabel =
    importDeltaMs >= 0
      ? `+${importDeltaMs} ms longer`
      : `${Math.abs(importDeltaMs)} ms faster`;

  return {
    track: 'ssr-mixed',
    title:
      'Mixed 1,000-entry React server render (400 plain <T>, 100 rich <T>, 500 useGT)',
    metrics: [
      {
        id: 'ssr-mixed-warm',
        title: 'Warm server renderToString of 1,000-entry mixed page',
        unit: 'ms',
        columns: ['stable', 'v12'],
        rows: [
          row(warm, 'No compiler (default), fr', 'nocompiler-fr'),
          row(warm, 'No compiler (default), en', 'nocompiler-en'),
          row(warm, 'Compiler ON, fr', 'compiler-fr'),
          row(warm, 'Compiler ON, en', 'compiler-en'),
        ],
        notes: `Median (p90) over ${rounds} interleaved fresh Node processes (400 timed renders after 200 warm-up).`,
      },
      {
        id: 'ssr-mixed-first',
        title:
          'First render in a fresh process (includes catalog read + JSON.parse)',
        unit: 'ms',
        columns: ['stable', 'v12'],
        rows: [
          row(first, 'No compiler, fr', 'nocompiler-fr'),
          row(first, 'Compiler ON, fr', 'compiler-fr'),
        ],
        notes:
          'First getTranslationsSnapshot + renderToString after modules are imported.',
      },
      {
        id: 'gt-react-server-import',
        title:
          "One-time import('gt-react') cost in Node (React already loaded)",
        unit: 'ms',
        columns: ['stable', 'v12'],
        rows: [
          {
            label: "import('gt-react') server entry",
            stable: stableImportMedian,
            v12: v12ImportMedian,
            p90: {
              stable: round(percentile(imports.stable, 90), 2),
              v12: round(percentile(imports.v12, 90), 2),
            },
          },
        ],
        notes: `Known v12 trade-off: v12 ships unbundled ESM for tree-shaking, so initial Node module linking measured ${importDeltaLabel} once per process in this run.`,
      },
    ],
    caveats: [
      'Measures standalone react-dom/server renderToString in Node (no Next.js HTTP/RSC payload serialization).',
      'v12 server import time is slower once per fresh Node process due to unbundled ESM modules.',
    ],
  };
}
