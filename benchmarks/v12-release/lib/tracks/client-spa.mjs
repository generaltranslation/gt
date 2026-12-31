import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  CLIENT_SPA_EXPECTED_KEYS,
  CLIENT_SPA_RICH_ROWS,
  CLIENT_SPA_ROWS,
  generateClientSpaRows,
} from '../generators.mjs';
import { MARKER, accentText, writePseudoFr } from '../pseudo.mjs';
import { launchChromium, startStaticServer } from '../browser.mjs';
import { median, percentile, round } from '../stats.mjs';

const CANARY_EN =
  'Canary row 0: please review the quarterly report before Friday.';
const CANARY_FR = MARKER + accentText(CANARY_EN);

function buildSpaApp({ appDir, side, sidePkgDir }) {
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
    JSON.stringify({ ...sidePkg, name: `client-spa-${side}` }, null, 2) + '\n'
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
    "import { vite as gtCompiler } from '@generaltranslation/compiler';",
    "import gtConfig from './gt.config.json' with { type: 'json' };",
  ];
  const plugins = ['react()', 'gtCompiler(gtConfig)'];
  if (isV12) {
    imports.push("import { gtReact } from 'gt-react/vite';");
    plugins.push('gtReact()');
  }
  w(
    'vite.config.ts',
    `${imports.join('\n')}\n\nexport default defineConfig({\n  plugins: [${plugins.join(', ')}],\n  build: { modulePreload: { polyfill: false } },\n});\n`
  );
  w(
    'index.html',
    `<!doctype html><html lang="en"><head><meta charset="UTF-8"><title>client-spa</title></head><body><div id="root"></div><script type="module" src="/src/index.ts"></script></body></html>\n`
  );
  w(
    'src/loadTranslations.ts',
    `export default async function loadTranslations(locale: string) {\n  try { return (await import(\`./_gt/\${locale}.json\`)).default; }\n  catch { return {}; }\n}\n`
  );
  w('src/_gt/fr.json', '{}\n');
  w(
    'src/index.ts',
    `import { initializeGTSPA } from '${isV12 ? 'gt-react/spa' : 'gt-react'}';\nimport gtConfig from '../gt.config.json';\nimport loadTranslations from './loadTranslations';\nawait initializeGTSPA({ ...gtConfig, loadTranslations });\nawait import('./main');\n`
  );
  w('src/rows.tsx', generateClientSpaRows(side));
  w(
    'src/App.tsx',
    `import { useState } from 'react';
import { ROWS } from './rows';

export default function App() {
  const [count] = useState(5);
  return (
    <main>
      {ROWS.map((Row, i) => <Row key={i} count={count} />)}
    </main>
  );
}
`
  );
  w(
    'src/main.tsx',
    `import { createRoot } from 'react-dom/client';\nimport App from './App';\ncreateRoot(document.getElementById('root')!).render(<App />);\n`
  );

  const bin = (b) => path.join(sidePkgDir, 'node_modules', '.bin', b);
  execFileSync(bin('gt'), ['generate'], {
    cwd: appDir,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const { entries: catalogKeys } = writePseudoFr(
    path.join(appDir, 'src', '_gt')
  );
  if (catalogKeys !== CLIENT_SPA_EXPECTED_KEYS) {
    throw new Error(
      `client-spa (${side}) extracted ${catalogKeys} unique catalog keys, expected ${CLIENT_SPA_EXPECTED_KEYS}`
    );
  }
  execFileSync(bin('vite'), ['build', '--logLevel', 'warn'], {
    cwd: appDir,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return { distDir: path.join(appDir, 'dist'), catalogKeys };
}

async function measureColdSpaLoad(browser, distDir, rate) {
  const srv = await startStaticServer(distDir);
  const context = await browser.newContext();
  try {
    await context.addCookies([
      { name: 'generaltranslation.locale', value: 'fr', url: srv.url },
    ]);
    const page = await context.newPage();
    await page.addInitScript((canary) => {
      window.__bench = { firstFrFrame: null, longTasks: [] };
      try {
        const po = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            window.__bench.longTasks.push({
              start: e.startTime,
              duration: e.duration,
            });
          }
        });
        po.observe({ type: 'longtask', buffered: true });
      } catch {
        // longtask observer is optional if unsupported
      }
      const check = () => {
        if (window.__bench.firstFrFrame !== null) return;
        const el = document.querySelector('[data-canary] > span');
        if (el && el.textContent && el.textContent.includes(canary)) {
          window.requestAnimationFrame(() => {
            const ch = new MessageChannel();
            ch.port1.onmessage = () => {
              if (window.__bench.firstFrFrame === null) {
                window.__bench.firstFrFrame = performance.now();
              }
            };
            ch.port2.postMessage(null);
          });
        }
      };
      const mo = new window.MutationObserver(check);
      document.addEventListener('DOMContentLoaded', () => {
        mo.observe(document.documentElement, {
          childList: true,
          subtree: true,
          characterData: true,
        });
        check();
      });
    }, CANARY_FR);

    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    await page.goto(srv.url, { waitUntil: 'load' });
    await page.waitForFunction(
      () => window.__bench && window.__bench.firstFrFrame !== null,
      null,
      { timeout: 20000 }
    );

    const metrics = await page.evaluate(
      ({ marker, expectedRows }) => {
        const rows = document.querySelectorAll('.row');
        let plainMarked = 0;
        let richMarked = 0;
        let btnMarked = 0;
        for (const r of rows) {
          const span = r.querySelector('span:not([data-rich])');
          const richSpan = r.querySelector('span[data-rich]');
          const btn = r.querySelector('button');
          if (span && (span.textContent || '').includes(marker)) plainMarked++;
          if (richSpan && (richSpan.textContent || '').includes(marker)) {
            richMarked++;
          }
          if (btn && (btn.textContent || '').includes(marker)) btnMarked++;
        }
        const ff = window.__bench.firstFrFrame;
        let tbt = 0;
        for (const t of window.__bench.longTasks) {
          if (t.start <= ff && t.duration > 50) tbt += t.duration - 50;
        }
        return {
          firstFrFrame: ff,
          tbt,
          rowCount: rows.length,
          plainMarked,
          richMarked,
          btnMarked,
          expectedRows,
        };
      },
      { marker: MARKER, expectedRows: CLIENT_SPA_ROWS }
    );

    if (
      metrics.rowCount !== CLIENT_SPA_ROWS ||
      metrics.plainMarked !== CLIENT_SPA_ROWS ||
      metrics.richMarked !== CLIENT_SPA_RICH_ROWS ||
      metrics.btnMarked !== CLIENT_SPA_ROWS
    ) {
      throw new Error(
        `client-spa check failed: rows=${metrics.rowCount} plain=${metrics.plainMarked} rich=${metrics.richMarked}/${CLIENT_SPA_RICH_ROWS} btn=${metrics.btnMarked}`
      );
    }

    await page.waitForTimeout(200);
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');

    return {
      firstFrFrame: metrics.firstFrFrame,
      tbt: metrics.tbt,
      heapMB: heap.usedSize / (1024 * 1024),
    };
  } finally {
    await context.close();
    await srv.close();
  }
}

export async function runClientSpaTrack(ctx) {
  if (!ctx.playwrightDir) {
    return {
      track: 'client-spa',
      title: 'Browser SPA cold load, TBT, and JS heap',
      metrics: [],
      caveats: ['Skipped because Playwright was disabled.'],
    };
  }

  const trackDir = path.join(ctx.workDir, 'client-spa');
  const built = {
    stable: buildSpaApp({
      appDir: path.join(trackDir, 'stable'),
      side: 'stable',
      sidePkgDir: ctx.stableDir,
    }),
    v12: buildSpaApp({
      appDir: path.join(trackDir, 'v12'),
      side: 'v12',
      sidePkgDir: ctx.v12Dir,
    }),
  };

  const data = {
    1: {
      stable: { ff: [], tbt: [], heap: [] },
      v12: { ff: [], tbt: [], heap: [] },
    },
    4: {
      stable: { ff: [], tbt: [], heap: [] },
      v12: { ff: [], tbt: [], heap: [] },
    },
  };

  const browser = await launchChromium(ctx.playwrightDir);
  try {
    for (const side of ['stable', 'v12']) {
      await measureColdSpaLoad(browser, built[side].distDir, 1);
    }
    for (let r = 0; r < ctx.browserRounds; r++) {
      const rates = r % 2 === 0 ? [1, 4] : [4, 1];
      const sides = r % 2 === 0 ? ['stable', 'v12'] : ['v12', 'stable'];
      for (const rate of rates) {
        for (const side of sides) {
          const sample = await measureColdSpaLoad(
            browser,
            built[side].distDir,
            rate
          );
          data[rate][side].ff.push(sample.firstFrFrame);
          data[rate][side].tbt.push(sample.tbt);
          data[rate][side].heap.push(sample.heapMB);
        }
      }
    }
  } finally {
    await browser.close();
  }

  const mkRow = (label, rate, field, digits = 1) => ({
    label,
    stable: round(median(data[rate].stable[field]), digits),
    v12: round(median(data[rate].v12[field]), digits),
    p90: {
      stable: round(percentile(data[rate].stable[field], 90), digits),
      v12: round(percentile(data[rate].v12[field], 90), digits),
    },
  });

  return {
    track: 'client-spa',
    title:
      'Browser SPA cold load, Total Blocking Time, and JS heap (1,000 rows, compiler ON)',
    metrics: [
      {
        id: 'spa-first-translated-frame',
        title: 'Cold navigation start to first frame showing fr text',
        unit: 'ms',
        columns: ['stable', 'v12'],
        rows: [mkRow('1× CPU', 1, 'ff'), mkRow('4× CPU', 4, 'ff')],
        notes: `Median (p90) over ${ctx.browserRounds} fresh Chromium contexts (cold HTTP cache, localhost static server).`,
      },
      {
        id: 'spa-tbt',
        title: 'Total Blocking Time before first translated frame',
        unit: 'ms',
        columns: ['stable', 'v12'],
        rows: [mkRow('1× CPU', 1, 'tbt'), mkRow('4× CPU', 4, 'tbt')],
        notes:
          'Sum of (duration − 50 ms) across PerformanceObserver longtask entries before first fr frame.',
      },
      {
        id: 'spa-js-heap',
        title: 'JS heap used after load and forced GC',
        unit: 'MB',
        columns: ['stable', 'v12'],
        rows: [mkRow('1,000 rows + fr catalog (1× CPU)', 1, 'heap', 2)],
        notes:
          'CDP HeapProfiler.collectGarbage ×2, then Runtime.getHeapUsage().usedSize.',
      },
    ],
    caveats: [
      `Synthetic 1,000-row Vite SPA (${built.stable.catalogKeys.toLocaleString('en-US')} stable / ${built.v12.catalogKeys.toLocaleString('en-US')} v12 unique catalog keys across 1,000 plain <T>, 200 rich <T>, and 1,000 useGT calls) served over localhost with CDP CPU throttling.`,
      'Full list re-render under initializeGTSPA is intentionally excluded from headline claims because ~79% of v11 cost there comes from repeated document.cookie reads; use t-component (<GTProvider>) and usegt-t for apples-to-apples re-render speed.',
    ],
  };
}
