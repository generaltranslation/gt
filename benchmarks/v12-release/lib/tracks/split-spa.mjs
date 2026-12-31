import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launchChromium } from '../browser.mjs';
import { npmInstall } from '../install.mjs';
import { median, percentile, round, toKB } from '../stats.mjs';
import { buildApps, variants } from '../split-spa/app.mjs';
import {
  credentials,
  network,
  serve,
  visit,
  verifyDelivery,
} from '../split-spa/measure.mjs';
import { expectedText, makeSpec, seed } from '../split-spa/spec.mjs';

export const profiles = [
  { messages: 1000, routes: 24 },
  { messages: 10000, routes: 40 },
  { messages: 50000, routes: 150 },
];

// Pin the bundler and React versions used to generate the original release fixtures.
const toolchain = {
  react: '19.3.1',
  'react-dom': '19.3.1',
  vite: '8.4.2',
  '@vitejs/plugin-react': '6.3.1',
  esbuild: '0.28.2',
};

function install(dir, versions) {
  const deps = { ...toolchain };
  for (const name of ['gt-react', '@generaltranslation/compiler', 'gt'])
    deps[name] = versions[name];
  npmInstall(dir, deps);
  return dir;
}

async function measureProfile({ builds, spec, browser, tls, rounds }) {
  const expected = {
    en: expectedText(spec, 'en'),
    fr: expectedText(spec, 'fr'),
  };
  const servers = {};
  const visits = {};
  const times = {};
  try {
    for (const key of variants) {
      const server = await serve(builds[key], tls);
      servers[key] = server;
      visits[key] = {};
      times[key] = [];
      for (const locale of ['en', 'fr']) {
        visits[key][locale] = await visit(
          browser,
          server,
          locale,
          expected[locale],
          false
        );
      }
      const { fr } = visits[key];
      verifyDelivery(key, fr.files, server.assets);
      process.stdout.write(
        `[split-spa] ${key}: ${fr.total.brotli} B (Brotli), ${fr.requests} requests\n`
      );
    }
    for (let i = 0; i < rounds; i++) {
      for (const key of i % 2 ? [...variants].reverse() : variants) {
        const sample = await visit(
          browser,
          servers[key],
          'fr',
          expected.fr,
          true
        );
        const reference = visits[key].fr;
        assert.deepEqual(
          sample.total,
          reference.total,
          key + ' downloaded different bytes under throttling'
        );
        times[key].push(Math.round(sample.time));
      }
      process.stdout.write(`[split-spa] round ${i + 1}/${rounds} complete\n`);
    }
    return { visits, times };
  } finally {
    await Promise.all(Object.values(servers).map((s) => s.close()));
  }
}

export function summarizeSplitSpa(results) {
  const columns = variants.map((key) => (key === 'stable' ? 'v11' : key));
  function values(profile, get) {
    return Object.fromEntries(
      variants.map((key, i) => [columns[i], get(profile, key)])
    );
  }
  function row(profile, get) {
    const label = `${profile.messages.toLocaleString('en-US')} messages / ${profile.routes} routes`;
    return { label, ...values(profile, get) };
  }
  function bytesMetric(id, title, locale, field) {
    return {
      id,
      title,
      unit: 'kB, Brotli',
      columns,
      rows: results.map((r) =>
        row(r, (p, key) => toKB(p.visits[key][locale][field].brotli))
      ),
    };
  }
  const largest = results.at(-1);
  const full = largest.visits.stable.fr.total.brotli;
  const split = largest.visits.minified.fr.total.brotli;
  const notes = `At ${largest.messages.toLocaleString('en-US')} messages, v11 transferred ${full.toLocaleString('en-US')} bytes. Split v12 with minified hashes transferred ${split.toLocaleString('en-US')} bytes (${round(full / split, 2)}× ratio, ${round(100 * (1 - split / full), 1)}% reduction).`;
  return [
    { ...bytesMetric('fr-total', 'French first visit', 'fr', 'total'), notes },
    bytesMetric(
      'fr-translations',
      'Translation assets including the import map',
      'fr',
      'translations'
    ),
    bytesMetric('fr-js', 'Other JavaScript on a French visit', 'fr', 'js'),
    bytesMetric('en-total', 'English first visit', 'en', 'total'),
    {
      id: 'fr-requests',
      title: 'French first visit',
      unit: 'requests',
      columns,
      rows: results.map((r) => row(r, (p, key) => p.visits[key].fr.requests)),
    },
    {
      id: 'fr-time',
      title: 'First frame with the complete French text',
      unit: 'ms, median',
      columns,
      rows: results.map((r) => ({
        ...row(r, (p, key) => round(median(p.times[key]), 1)),
        p90: values(r, (p, key) => percentile(p.times[key], 90)),
      })),
    },
  ];
}

export async function runSplitSpaTrack(ctx) {
  const base = {
    track: 'split-spa',
    title: 'Cold Vite SPA visits with split translations',
  };
  if (!ctx.playwrightDir)
    return {
      ...base,
      metrics: [],
      caveats: ['Skipped because Playwright was disabled.'],
    };
  assert.match(
    ctx.versions.stable['gt-react'],
    /^11\./,
    'Pin a v11 baseline with --stable'
  );
  assert.match(
    ctx.versions.v12['gt-react'],
    /^12\./,
    'Pin a v12 build with --v12'
  );
  const dir = path.join(ctx.workDir, 'split-spa');
  const sides = {
    stableDir: install(path.join(dir, 'pkgs/stable'), ctx.versions.stable),
    v12Dir: install(path.join(dir, 'pkgs/v12'), ctx.versions.v12),
  };
  const tls = credentials();
  const results = [];
  const playwright = JSON.parse(
    fs.readFileSync(
      path.join(ctx.playwrightDir, 'node_modules/playwright/package.json'),
      'utf8'
    )
  ).version;
  let chromium;
  for (const profile of profiles) {
    process.stdout.write(
      `[split-spa] Building ${profile.messages} messages on ${profile.routes} routes\n`
    );
    const root = fs.mkdtempSync(path.join(dir, 'apps-'));
    try {
      const spec = makeSpec(profile);
      const builds = buildApps(sides, root, spec);
      const browser = await launchChromium(ctx.playwrightDir);
      chromium = browser.version();
      try {
        const measured = await measureProfile({
          builds,
          spec,
          browser,
          tls,
          rounds: ctx.browserRounds,
        });
        results.push({ ...profile, ...measured });
      } finally {
        await browser.close();
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
  return {
    ...base,
    seed,
    toolchain: { ...toolchain, playwright, chromium },
    network,
    results,
    metrics: summarizeSplitSpa(results),
    caveats: [
      `This track pins React ${toolchain.react} and Vite ${toolchain.vite} and runs on Chromium ${chromium} with Playwright ${playwright}.`,
      'v11 and v12 load a full catalog. Split uses v12 chunk splitting. Minified also enables minifyHashes.',
      'Each visit loads /r1 with an empty cache. Total bytes sum the compressed response bodies for HTML, JavaScript and translation files, excluding headers.',
      `Each build ran ${ctx.browserRounds} timed French ${ctx.browserRounds === 1 ? 'visit' : 'visits'} at 1.6 Mbit/s down, 750 kbit/s up and 150 ms latency, with no CPU throttling.`,
      'This fixture uses generated pseudo-French with lazy routes, shared components, and no msg() catalogs or dictionaries.',
    ],
  };
}
