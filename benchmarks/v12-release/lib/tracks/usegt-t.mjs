import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { USEGT_TOTAL, generateUseGtPage } from '../generators.mjs';
import { MARKER, accentText, writePseudoFr } from '../pseudo.mjs';
import { buildSsrApp, runSsrSample } from '../ssr-runner.mjs';
import { launchChromium, startStaticServer } from '../browser.mjs';
import { median, pairedDiffs, percentile, round } from '../stats.mjs';

const CANARY_EN = 'Canary label for the useGT benchmark.';
const CANARY_FR = MARKER + accentText(CANARY_EN);

function buildBrowserApp({ appDir, side, sidePkgDir, isControl }) {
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
    JSON.stringify({ ...sidePkg, name: `usegt-browser-${side}` }, null, 2) +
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
  if (!isControl) {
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
    `<!doctype html><html lang="en"><head><meta charset="UTF-8"><title>usegt-t</title></head><body><div id="root"></div><script type="module" src="/src/index.ts"></script></body></html>\n`
  );

  if (!isControl) {
    w(
      'src/loadTranslations.ts',
      `export default async function loadTranslations(locale: string) {\n  try { return (await import(\`./_gt/\${locale}.json\`)).default; }\n  catch { return {}; }\n}\n`
    );
    w('src/_gt/fr.json', '{}\n');
    w(
      'src/index.ts',
      `import { initializeGTSPA } from '${isV12 ? 'gt-react/spa' : 'gt-react'}';\nimport gtConfig from '../gt.config.json';\nimport loadTranslations from './loadTranslations';\nawait initializeGTSPA({ ...gtConfig, loadTranslations });\nawait import('./main');\n`
    );
  } else {
    w('src/index.ts', `await import('./main');\n`);
  }

  w(
    'src/Page.tsx',
    generateUseGtPage(side, { controlLocale: isControl ? 'fr' : null })
  );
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
  const [count, setCount] = useState(0);
  const bump = () => {
    const startSpin = performance.now();
    while (performance.now() - startSpin < 15) {}
    const t0 = performance.now();
    flushSync(() => setCount((n) => n + 1));
    window.__renders.push(performance.now() - t0);
  };
  return (
    <div data-count={count}>
      <button id="bump" type="button" onClick={bump}>bump</button>
      <span id="count">{count}</span>
      <Page name="Ada" />
    </div>
  );
}
`
  );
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

async function measureBrowserVariant(browser, distDir, rate) {
  const srv = await startStaticServer(distDir);
  const context = await browser.newContext();
  try {
    await context.addCookies([
      {
        name: 'generaltranslation.locale',
        value: 'fr',
        url: srv.url,
      },
    ]);
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    await page.goto(srv.url, { waitUntil: 'load' });
    await page.waitForFunction(
      (canary) => {
        const el = document.querySelector('[data-canary]');
        return Boolean(el && el.textContent && el.textContent.includes(canary));
      },
      CANARY_FR,
      { timeout: 15000 }
    );

    const check = await page.evaluate((marker) => {
      const items = document.querySelectorAll('li');
      let marked = 0;
      for (const el of items) {
        if ((el.textContent || '').includes(marker)) marked++;
      }
      return {
        liCount: items.length,
        marked,
        isolated: window.crossOriginIsolated,
      };
    }, MARKER);
    if (check.liCount !== USEGT_TOTAL || check.marked !== USEGT_TOTAL) {
      throw new Error(
        `usegt-t browser check failed: li=${check.liCount}, marked=${check.marked}`
      );
    }

    const renders = await page.evaluate(async () => {
      const btn = document.getElementById('bump');
      for (let i = 0; i < 25; i++) {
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

export async function runUseGtTrack(ctx) {
  const trackDir = path.join(ctx.workDir, 'usegt-t');
  const rounds = ctx.rounds;
  const browserRounds = ctx.browserRounds;

  const built = {};
  for (const side of ['stable', 'v12']) {
    built[side] = await buildSsrApp({
      appDir: path.join(trackDir, 'server', side),
      side,
      sidePkgDir: side === 'v12' ? ctx.v12Dir : ctx.stableDir,
      pageSource: generateUseGtPage(side),
      controlFrSource: generateUseGtPage(side, { controlLocale: 'fr' }),
      controlEnSource: generateUseGtPage(side, { controlLocale: 'en' }),
      renderProps: 'name="Ada"',
    });
  }

  const ssrConfigs = [
    { key: 'compiler-fr', build: 'entryCompiler', locale: 'fr' },
    { key: 'compiler-en', build: 'entryCompiler', locale: 'en' },
    { key: 'nocompiler-fr', build: 'entryNoCompiler', locale: 'fr' },
    { key: 'nocompiler-en', build: 'entryNoCompiler', locale: 'en' },
    { key: 'control-fr', build: 'entryControl', locale: 'fr' },
    { key: 'control-en', build: 'entryControl', locale: 'en' },
  ];

  const ssrRaw = {};
  for (const side of ['stable', 'v12']) {
    ssrRaw[side] = Object.fromEntries(ssrConfigs.map((c) => [c.key, []]));
  }

  for (let r = 0; r < rounds; r++) {
    const sides = r % 2 === 0 ? ['stable', 'v12'] : ['v12', 'stable'];
    const configs = r % 2 === 0 ? ssrConfigs : [...ssrConfigs].reverse();
    for (const cfg of configs) {
      for (const side of sides) {
        const res = runSsrSample({
          entryPath: built[side][cfg.build],
          catalogDir: built[side].catalogDir,
          locale: cfg.locale,
          warmup: 300,
          iters: 600,
          expectedMarkers: USEGT_TOTAL,
          expectedCanary: cfg.locale === 'fr' ? CANARY_FR : CANARY_EN,
        });
        ssrRaw[side][cfg.key].push(res.warmMedianMs);
      }
    }
  }

  const summarizeSsrRow = (label, key) => ({
    label,
    stable: round(median(ssrRaw.stable[key]), 3),
    v12: round(median(ssrRaw.v12[key]), 3),
    p90: {
      stable: round(percentile(ssrRaw.stable[key], 90), 3),
      v12: round(percentile(ssrRaw.v12[key], 90), 3),
    },
  });

  const summarizeOwnNsRow = (label, key, ctrlKey) => {
    const stableDiffs = pairedDiffs(
      ssrRaw.stable[key],
      ssrRaw.stable[ctrlKey]
    ).map((ms) => (ms * 1e6) / USEGT_TOTAL);
    const v12Diffs = pairedDiffs(ssrRaw.v12[key], ssrRaw.v12[ctrlKey]).map(
      (ms) => (ms * 1e6) / USEGT_TOTAL
    );
    return {
      label,
      stable: round(median(stableDiffs), 0),
      v12: round(median(v12Diffs), 0),
      p90: {
        stable: round(percentile(stableDiffs, 90), 0),
        v12: round(percentile(v12Diffs, 90), 0),
      },
    };
  };

  const metrics = [
    {
      id: 'server-usegt-render-1000',
      title: 'Server renderToString of 1,000 useGT() t calls (warm)',
      unit: 'ms',
      columns: ['stable', 'v12'],
      rows: [
        summarizeSsrRow('Compiler ON, fr (translated)', 'compiler-fr'),
        summarizeSsrRow('Compiler ON, en (source)', 'compiler-en'),
        summarizeSsrRow('No compiler (runtime hash), fr', 'nocompiler-fr'),
        summarizeSsrRow('No compiler (runtime hash), en', 'nocompiler-en'),
        summarizeSsrRow('Control (plain literals, no GT), fr', 'control-fr'),
        summarizeSsrRow('Control (plain literals, no GT), en', 'control-en'),
      ],
      notes: `Median (p90) over ${rounds} interleaved fresh Node processes (600 timed renders after 300 warm-up). Includes getTranslationsSnapshot + GTProvider + React renderToString.`,
    },
    {
      id: 'server-usegt-own-ns',
      title: "Server: t's own cost per call (GT minus plain-literal control)",
      unit: 'ns',
      columns: ['stable', 'v12'],
      rows: [
        summarizeOwnNsRow('Compiler ON, fr', 'compiler-fr', 'control-fr'),
        summarizeOwnNsRow('Compiler ON, en', 'compiler-en', 'control-en'),
        summarizeOwnNsRow('No compiler, fr', 'nocompiler-fr', 'control-fr'),
        summarizeOwnNsRow('No compiler, en', 'nocompiler-en', 'control-en'),
      ],
      notes: 'Paired per-round (GT − control) / 1,000 calls, in nanoseconds.',
    },
  ];

  if (ctx.playwrightDir) {
    const dists = {
      stable: buildBrowserApp({
        appDir: path.join(trackDir, 'client', 'stable'),
        side: 'stable',
        sidePkgDir: ctx.stableDir,
        isControl: false,
      }),
      v12: buildBrowserApp({
        appDir: path.join(trackDir, 'client', 'v12'),
        side: 'v12',
        sidePkgDir: ctx.v12Dir,
        isControl: false,
      }),
      control: buildBrowserApp({
        appDir: path.join(trackDir, 'client', 'control'),
        side: 'v12',
        sidePkgDir: ctx.v12Dir,
        isControl: true,
      }),
    };

    const browser = await launchChromium(ctx.playwrightDir);
    const rates = [1, 4];
    const browserRaw = {
      1: { stable: [], v12: [], control: [] },
      4: { stable: [], v12: [], control: [] },
    };

    try {
      // Warm-up round
      for (const variant of ['stable', 'v12', 'control']) {
        await measureBrowserVariant(browser, dists[variant], 1);
      }
      for (let r = 0; r < browserRounds; r++) {
        const rateOrder = r % 2 === 0 ? rates : [...rates].reverse();
        const varOrder =
          r % 2 === 0
            ? ['stable', 'v12', 'control']
            : ['control', 'v12', 'stable'];
        for (const rate of rateOrder) {
          for (const variant of varOrder) {
            browserRaw[rate][variant].push(
              await measureBrowserVariant(browser, dists[variant], rate)
            );
          }
        }
      }
    } finally {
      await browser.close();
    }

    metrics.push(
      {
        id: 'browser-usegt-rerender-1000',
        title:
          'Browser: full re-render of 1,000 useGT() t calls (Vite SPA, compiler ON)',
        unit: 'ms',
        columns: ['stable', 'v12'],
        rows: [
          {
            label: '1× CPU, fr',
            stable: round(median(browserRaw[1].stable), 3),
            v12: round(median(browserRaw[1].v12), 3),
            p90: {
              stable: round(percentile(browserRaw[1].stable, 90), 3),
              v12: round(percentile(browserRaw[1].v12, 90), 3),
            },
          },
          {
            label: '4× CPU, fr',
            stable: round(median(browserRaw[4].stable), 3),
            v12: round(median(browserRaw[4].v12), 3),
            p90: {
              stable: round(percentile(browserRaw[4].stable, 90), 3),
              v12: round(percentile(browserRaw[4].v12, 90), 3),
            },
          },
          {
            label: 'Control (plain literals, no GT), 1× CPU',
            stable: round(median(browserRaw[1].control), 3),
            v12: round(median(browserRaw[1].control), 3),
          },
          {
            label: 'Control (plain literals, no GT), 4× CPU',
            stable: round(median(browserRaw[4].control), 3),
            v12: round(median(browserRaw[4].control), 3),
          },
        ],
        notes: `Median (p90) over ${browserRounds} fresh Chromium contexts (median of 25 flushSync clicks each, 15 ms pre-click spin to avoid efficiency-core scheduling).`,
      },
      {
        id: 'browser-usegt-own-ns',
        title:
          "Browser: t's own cost per call (GT minus plain-literal control)",
        unit: 'ns',
        columns: ['stable', 'v12'],
        rows: [1, 4].map((rate) => {
          const sDiff = pairedDiffs(
            browserRaw[rate].stable,
            browserRaw[rate].control
          ).map((ms) => (ms * 1e6) / USEGT_TOTAL);
          const vDiff = pairedDiffs(
            browserRaw[rate].v12,
            browserRaw[rate].control
          ).map((ms) => (ms * 1e6) / USEGT_TOTAL);
          return {
            label: `${rate}× CPU, fr`,
            stable: round(median(sDiff), 0),
            v12: round(median(vDiff), 0),
            p90: {
              stable: round(percentile(sDiff, 90), 0),
              v12: round(percentile(vDiff, 90), 0),
            },
          };
        }),
        notes: 'Paired per-round (GT − control) / 1,000 calls, in nanoseconds.',
      }
    );
  }

  return {
    track: 'usegt-t',
    title: 'Standalone useGT() t function render cost',
    metrics,
    caveats: [
      '10 section components each calling useGT() once and rendering 100 strings (10% with a {name} variable); no <T>.',
      'Totals include React render/commit work (see control rows); own-cost rows subtract the paired plain-literal control.',
    ],
  };
}
