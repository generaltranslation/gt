import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { T_BENCH_COUNT, generateTComponentPage } from '../generators.mjs';
import { MARKER, accentText, writePseudoFr } from '../pseudo.mjs';
import { buildSsrApp, runSsrSample } from '../ssr-runner.mjs';
import { launchChromium, startStaticServer } from '../browser.mjs';
import { median, pairedDiffs, percentile, round } from '../stats.mjs';

const PLAIN_CANARY_EN = 'Canary paragraph for the T component benchmark.';
const PLAIN_CANARY_FR = MARKER + accentText(PLAIN_CANARY_EN);
const RICH_CANARY_EN = 'Canary rich paragraph 0: hello ';
const RICH_CANARY_FR = MARKER + accentText(RICH_CANARY_EN);

function buildTBrowserApp({
  appDir,
  side,
  sidePkgDir,
  variant,
  useCompiler,
  isControl,
}) {
  fs.rmSync(appDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(appDir, 'src', '_gt'), { recursive: true });
  fs.symlinkSync(
    path.join(sidePkgDir, 'node_modules'),
    path.join(appDir, 'node_modules')
  );

  const sidePkg = JSON.parse(
    fs.readFileSync(path.join(sidePkgDir, 'package.json'), 'utf8')
  );
  const w = (rel, content) => fs.writeFileSync(path.join(appDir, rel), content);
  w(
    'package.json',
    JSON.stringify({ ...sidePkg, name: `t-comp-${variant}-${side}` }, null, 2) +
      '\n'
  );
  w(
    'gt.config.json',
    JSON.stringify(
      {
        defaultLocale: 'en',
        locales: ['fr'],
        files: { gt: { output: 'src/_gt/[locale].json' } },
      },
      null,
      2
    ) + '\n'
  );

  const isV12 = side === 'v12';
  const imports = [
    "import { defineConfig } from 'vite';",
    "import react from '@vitejs/plugin-react';",
  ];
  const plugins = ['react()'];
  if (!isControl && useCompiler) {
    imports.push(
      "import { vite as gtCompiler } from '@generaltranslation/compiler';"
    );
    imports.push(
      "import gtConfig from './gt.config.json' with { type: 'json' };"
    );
    plugins.push('gtCompiler(gtConfig)');
    if (isV12) {
      imports.push("import { gtReact } from 'gt-react/vite';");
      plugins.push('gtReact()');
    }
  }
  w(
    'vite.config.ts',
    `${imports.join('\n')}\n\nexport default defineConfig({\n  plugins: [${plugins.join(', ')}],\n  build: { modulePreload: { polyfill: false } },\n});\n`
  );
  w(
    'index.html',
    `<!doctype html><html lang="en"><head><meta charset="UTF-8"><title>t-component</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>\n`
  );
  w(
    'src/Page.tsx',
    generateTComponentPage(side, variant, {
      controlLocale: isControl ? 'fr' : null,
    })
  );
  w('src/_gt/fr.json', '{}\n');

  // Wrap in <GTProvider locale="fr" translations={{ fr: frCatalog }}> on BOTH sides so
  // v11 does not hit document.cookie per <T> — isolating pure <T> component render cost.
  if (!isControl) {
    w(
      'src/App.tsx',
      `import { useState } from 'react';
import { flushSync } from 'react-dom';
import { GTProvider, initializeGT } from 'gt-react';
import frCatalog from './_gt/fr.json';
import { Page } from './Page';

initializeGT({
  defaultLocale: 'en',
  locales: ['en', 'fr'],
  loadTranslations: async (loc: string) => (loc === 'fr' ? frCatalog : {}),
});

const SNAPSHOT = { fr: frCatalog };

declare global {
  interface Window { __renders: number[]; }
}
window.__renders = [];

export default function App() {
  const [count, setCount] = useState(3);
  const bump = () => {
    const startSpin = performance.now();
    while (performance.now() - startSpin < 15) {}
    const t0 = performance.now();
    flushSync(() => setCount((n) => n + 1));
    window.__renders.push(performance.now() - t0);
  };
  return (
    <GTProvider locale="fr" translations={SNAPSHOT as never}>
      <button id="bump" type="button" onClick={bump}>bump</button>
      <span id="count">{count}</span>
      <Page name="Ada" count={count} />
    </GTProvider>
  );
}
`
    );
  } else {
    w(
      'src/App.tsx',
      `import { useState } from 'react';
import { flushSync } from 'react-dom';
import { Page } from './Page';

declare global {
  interface Window { __renders: number[]; }
}
window.__renders = [];

export default function App() {
  const [count, setCount] = useState(3);
  const bump = () => {
    const startSpin = performance.now();
    while (performance.now() - startSpin < 15) {}
    const t0 = performance.now();
    flushSync(() => setCount((n) => n + 1));
    window.__renders.push(performance.now() - t0);
  };
  return (
    <>
      <button id="bump" type="button" onClick={bump}>bump</button>
      <span id="count">{count}</span>
      <Page name="Ada" count={count} />
    </>
  );
}
`
    );
  }
  w(
    'src/main.tsx',
    `import { createRoot } from 'react-dom/client';\nimport App from './App';\ncreateRoot(document.getElementById('root')!).render(<App />);\n`
  );

  const bin = (b) => path.join(sidePkgDir, 'node_modules', '.bin', b);
  if (!isControl) {
    execFileSync(bin('gt'), ['generate'], {
      cwd: appDir,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    writePseudoFr(path.join(appDir, 'src', '_gt'));
  }
  execFileSync(bin('vite'), ['build', '--logLevel', 'warn'], {
    cwd: appDir,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return path.join(appDir, 'dist');
}

async function measureTBrowserVariant(browser, distDir, canary, rate) {
  const srv = await startStaticServer(distDir);
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    await page.goto(srv.url, { waitUntil: 'load' });
    await page.waitForFunction(
      (c) => {
        const el = document.querySelector('[data-canary]');
        return Boolean(el && el.textContent && el.textContent.includes(c));
      },
      canary,
      { timeout: 15000 }
    );

    const check = await page.evaluate((marker) => {
      const items = document.querySelectorAll('main p');
      let marked = 0;
      for (const el of items) {
        if ((el.textContent || '').includes(marker)) marked++;
      }
      return { count: items.length, marked };
    }, MARKER);
    if (check.count !== T_BENCH_COUNT || check.marked !== T_BENCH_COUNT) {
      throw new Error(
        `t-component browser check failed: p=${check.count}, marked=${check.marked}`
      );
    }

    const renders = await page.evaluate(async () => {
      const btn = document.getElementById('bump');
      for (let i = 0; i < 20; i++) {
        btn.click();
        await new Promise((r) =>
          window.requestAnimationFrame(() => window.requestAnimationFrame(r))
        );
      }
      return window.__renders;
    });
    return median(renders);
  } finally {
    await context.close();
    await srv.close();
  }
}

export async function runTComponentTrack(ctx) {
  const trackDir = path.join(ctx.workDir, 't-component');
  const rounds = ctx.rounds;
  const browserRounds = ctx.browserRounds;
  const variants = [
    {
      id: 'plain',
      label: '500 plain <T>',
      canaryEn: PLAIN_CANARY_EN,
      canaryFr: PLAIN_CANARY_FR,
    },
    {
      id: 'rich',
      label: '500 rich <T> (<Var>+<Num>+<Plural>)',
      canaryEn: RICH_CANARY_EN,
      canaryFr: RICH_CANARY_FR,
    },
  ];

  const metrics = [];

  for (const v of variants) {
    const built = {};
    for (const side of ['stable', 'v12']) {
      built[side] = await buildSsrApp({
        appDir: path.join(trackDir, 'server', `${v.id}-${side}`),
        side,
        sidePkgDir: side === 'v12' ? ctx.v12Dir : ctx.stableDir,
        pageSource: generateTComponentPage(side, v.id),
        controlFrSource: generateTComponentPage(side, v.id, {
          controlLocale: 'fr',
        }),
        controlEnSource: generateTComponentPage(side, v.id, {
          controlLocale: 'en',
        }),
        renderProps: 'name="Ada" count={3}',
      });
    }

    const cfgs = [
      { key: 'compiler-fr', build: 'entryCompiler', locale: 'fr' },
      { key: 'compiler-en', build: 'entryCompiler', locale: 'en' },
      { key: 'nocompiler-fr', build: 'entryNoCompiler', locale: 'fr' },
      { key: 'nocompiler-en', build: 'entryNoCompiler', locale: 'en' },
      { key: 'control-fr', build: 'entryControl', locale: 'fr' },
      { key: 'control-en', build: 'entryControl', locale: 'en' },
    ];
    const raw = {
      stable: Object.fromEntries(cfgs.map((c) => [c.key, []])),
      v12: Object.fromEntries(cfgs.map((c) => [c.key, []])),
    };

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
            expectedMarkers: T_BENCH_COUNT,
            expectedCanary: cfg.locale === 'fr' ? v.canaryFr : v.canaryEn,
          });
          raw[side][cfg.key].push(res.warmMedianMs);
        }
      }
    }

    const ssrRow = (label, key) => ({
      label,
      stable: round(median(raw.stable[key]), 3),
      v12: round(median(raw.v12[key]), 3),
      p90: {
        stable: round(percentile(raw.stable[key], 90), 3),
        v12: round(percentile(raw.v12[key], 90), 3),
      },
    });

    const ownUsRow = (label, key, ctrlKey) => {
      const sDiff = pairedDiffs(raw.stable[key], raw.stable[ctrlKey]).map(
        (ms) => (ms * 1000) / T_BENCH_COUNT
      );
      const vDiff = pairedDiffs(raw.v12[key], raw.v12[ctrlKey]).map(
        (ms) => (ms * 1000) / T_BENCH_COUNT
      );
      return {
        label,
        stable: round(median(sDiff), 2),
        v12: round(median(vDiff), 2),
        p90: {
          stable: round(percentile(sDiff, 90), 2),
          v12: round(percentile(vDiff, 90), 2),
        },
      };
    };

    metrics.push(
      {
        id: `server-t-${v.id}`,
        title: `Server renderToString of ${v.label} (warm)`,
        unit: 'ms',
        columns: ['stable', 'v12'],
        rows: [
          ssrRow('Compiler ON, fr (translated)', 'compiler-fr'),
          ssrRow('Compiler ON, en (source)', 'compiler-en'),
          ssrRow('No compiler (runtime hash), fr', 'nocompiler-fr'),
          ssrRow('No compiler (runtime hash), en', 'nocompiler-en'),
          ssrRow('Control (plain JSX, no GT), fr', 'control-fr'),
          ssrRow('Control (plain JSX, no GT), en', 'control-en'),
        ],
        notes: `Median (p90) over ${rounds} interleaved fresh Node processes (400 timed renders after 200 warm-up).`,
      },
      {
        id: `server-t-${v.id}-own-us`,
        title: `Server: ${v.label} own cost per <T> (GT minus plain-JSX control)`,
        unit: 'µs',
        columns: ['stable', 'v12'],
        rows: [
          ownUsRow('Compiler ON, fr', 'compiler-fr', 'control-fr'),
          ownUsRow('Compiler ON, en', 'compiler-en', 'control-en'),
          ownUsRow('No compiler, fr', 'nocompiler-fr', 'control-fr'),
          ownUsRow('No compiler, en', 'nocompiler-en', 'control-en'),
        ],
        notes:
          'Paired per-round (GT − control) / 500 components, in microseconds.',
      }
    );

    if (ctx.playwrightDir) {
      const dists = {
        'stable-compiler': buildTBrowserApp({
          appDir: path.join(trackDir, 'client', `${v.id}-stable-compiler`),
          side: 'stable',
          sidePkgDir: ctx.stableDir,
          variant: v.id,
          useCompiler: true,
          isControl: false,
        }),
        'v12-compiler': buildTBrowserApp({
          appDir: path.join(trackDir, 'client', `${v.id}-v12-compiler`),
          side: 'v12',
          sidePkgDir: ctx.v12Dir,
          variant: v.id,
          useCompiler: true,
          isControl: false,
        }),
        'stable-nocompiler': buildTBrowserApp({
          appDir: path.join(trackDir, 'client', `${v.id}-stable-nocompiler`),
          side: 'stable',
          sidePkgDir: ctx.stableDir,
          variant: v.id,
          useCompiler: false,
          isControl: false,
        }),
        'v12-nocompiler': buildTBrowserApp({
          appDir: path.join(trackDir, 'client', `${v.id}-v12-nocompiler`),
          side: 'v12',
          sidePkgDir: ctx.v12Dir,
          variant: v.id,
          useCompiler: false,
          isControl: false,
        }),
        control: buildTBrowserApp({
          appDir: path.join(trackDir, 'client', `${v.id}-control`),
          side: 'v12',
          sidePkgDir: ctx.v12Dir,
          variant: v.id,
          useCompiler: false,
          isControl: true,
        }),
      };

      const keys = Object.keys(dists);
      const bRaw = {
        1: Object.fromEntries(keys.map((k) => [k, []])),
        4: Object.fromEntries(keys.map((k) => [k, []])),
      };
      const browser = await launchChromium(ctx.playwrightDir);
      try {
        for (const k of keys) {
          await measureTBrowserVariant(browser, dists[k], v.canaryFr, 1);
        }
        for (let r = 0; r < browserRounds; r++) {
          const rates = r % 2 === 0 ? [1, 4] : [4, 1];
          const kOrder = r % 2 === 0 ? keys : [...keys].reverse();
          for (const rate of rates) {
            for (const k of kOrder) {
              bRaw[rate][k].push(
                await measureTBrowserVariant(
                  browser,
                  dists[k],
                  v.canaryFr,
                  rate
                )
              );
            }
          }
        }
      } finally {
        await browser.close();
      }

      metrics.push({
        id: `browser-t-${v.id}`,
        title: `Browser: full re-render of ${v.label} under <GTProvider> (no cookie reads)`,
        unit: 'ms',
        columns: ['stable', 'v12'],
        rows: [
          {
            label: 'Compiler ON, 1× CPU, fr',
            stable: round(median(bRaw[1]['stable-compiler']), 3),
            v12: round(median(bRaw[1]['v12-compiler']), 3),
            p90: {
              stable: round(percentile(bRaw[1]['stable-compiler'], 90), 3),
              v12: round(percentile(bRaw[1]['v12-compiler'], 90), 3),
            },
          },
          {
            label: 'Compiler ON, 4× CPU, fr',
            stable: round(median(bRaw[4]['stable-compiler']), 3),
            v12: round(median(bRaw[4]['v12-compiler']), 3),
            p90: {
              stable: round(percentile(bRaw[4]['stable-compiler'], 90), 3),
              v12: round(percentile(bRaw[4]['v12-compiler'], 90), 3),
            },
          },
          {
            label: 'No compiler, 1× CPU, fr',
            stable: round(median(bRaw[1]['stable-nocompiler']), 3),
            v12: round(median(bRaw[1]['v12-nocompiler']), 3),
            p90: {
              stable: round(percentile(bRaw[1]['stable-nocompiler'], 90), 3),
              v12: round(percentile(bRaw[1]['v12-nocompiler'], 90), 3),
            },
          },
          {
            label: 'No compiler, 4× CPU, fr',
            stable: round(median(bRaw[4]['stable-nocompiler']), 3),
            v12: round(median(bRaw[4]['v12-nocompiler']), 3),
            p90: {
              stable: round(percentile(bRaw[4]['stable-nocompiler'], 90), 3),
              v12: round(percentile(bRaw[4]['v12-nocompiler'], 90), 3),
            },
          },
          {
            label: 'Control (plain JSX, no GT), 1× CPU',
            stable: round(median(bRaw[1].control), 3),
            v12: round(median(bRaw[1].control), 3),
          },
          {
            label: 'Control (plain JSX, no GT), 4× CPU',
            stable: round(median(bRaw[4].control), 3),
            v12: round(median(bRaw[4].control), 3),
          },
        ],
        notes: `Both versions render under <GTProvider locale="fr" translations={{ fr: frCatalog }}> so v11 does not re-parse document.cookie on each <T>. Median (p90) over ${browserRounds} fresh Chromium contexts (20 flushSync clicks each).`,
      });
    }
  }

  return {
    track: 't-component',
    title: 'Standalone <T> component render cost (plain and rich)',
    metrics,
    caveats: [
      'Browser <T> tests wrap both versions in <GTProvider locale="fr" translations={...}> to isolate pure <T> render cost without v11 SPA document.cookie overhead.',
      'Plain <T> tests 500 static paragraph components; rich <T> tests 500 components each containing <Var>, <Num>, and <Plural>.',
    ],
  };
}
