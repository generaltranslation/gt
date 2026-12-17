import { createHash } from 'node:crypto';
import { brotliCompressSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { buildEnvironment, translate, variants } from '../split-spa/app.mjs';
import { assetKind, totals, verifyDelivery } from '../split-spa/measure.mjs';
import { expectedText, makeSpec } from '../split-spa/spec.mjs';
import {
  profiles,
  runSplitSpaTrack,
  summarizeSplitSpa,
} from '../tracks/split-spa.mjs';

it.each([
  [1000, 24, '63a10d329c78efe00c14'],
  [10000, 40, '459165cca452199db743'],
  [50000, 150, '871eab7e38abf31e5476'],
])(
  'reproduces the launch text for %i messages and %i routes',
  (messages, routes, digest) => {
    const spec = makeSpec({ messages, routes });
    expect(profiles).toContainEqual({ messages, routes });
    expect(Object.keys(spec.messages)).toHaveLength(messages);
    expect(spec.routes).toHaveLength(routes);
    expect(spec.routes[1].groups).toEqual(['g0', 'g1']);
    const text = expectedText(spec, 'fr');
    expect(
      createHash('sha256')
        .update(JSON.stringify(text))
        .digest('hex')
        .slice(0, 20)
    ).toBe(digest);
    expect(text).not.toEqual(expectedText(spec, 'en'));
  }
);

it('preserves interpolation keys and translates both plural branches', () => {
  const variable = { i: 1, v: 'v', k: 'name' };
  expect(
    translate({
      t: 'Plural',
      d: { b: { one: ['One', variable], other: 'Many' } },
    })
  ).toEqual({
    t: 'Plural',
    d: { b: { one: ['Ôné', variable], other: 'Mànŷ' } },
  });
});

it('isolates production builds from inherited development and split settings', () => {
  const original = {
    PATH: '/bin',
    NODE_ENV: 'development',
    GT_API_KEY: 'unused',
    GT_PROJECT_ID: 'unused',
    GT_MINIFY_HASHES: 'true',
    GT_SPLIT_TRANSLATIONS: 'false',
    GT_SPLIT_TRANSLATIONS_BY: 'module',
  };
  expect(buildEnvironment(original)).toEqual({
    PATH: '/bin',
    NODE_ENV: 'production',
  });
  expect(original.NODE_ENV).toBe('development');
  expect(original.GT_SPLIT_TRANSLATIONS).toBe('false');
});

it('classifies full catalogs by manifest and counts repeated requests separately', () => {
  const catalogs = new Set(['assets/fr-x.js']);
  const files = [
    'index.html',
    'assets/main.js',
    'assets/fr-x.js',
    'assets/r1.fr.json',
    'assets/r1.fr.json',
  ].map((path) => ({
    kind: assetKind(path, catalogs),
    sizes: { raw: 10, gzip: 8, brotli: 7 },
  }));
  const result = totals(files);
  expect(result.requests).toBe(5);
  expect(result.js.raw).toBe(10);
  expect(result.translations).toEqual({ raw: 30, gzip: 24, brotli: 21 });
  expect(result.total.brotli).toBe(35);
});

it('rejects mislabeled baselines, missing route assets and mismatched hash modes', () => {
  const route = { path: '/assets/r1-abcdef.fr.123.json', kind: 'translations' };
  const assets = new Map([[route.path, { body: brotliCompressSync('[[1]]') }]]);
  expect(() => verifyDelivery('minified', [route], assets)).not.toThrow();
  expect(() => verifyDelivery('stable', [route], assets)).toThrow(
    /catalog module/
  );
  expect(() => verifyDelivery('split', [], assets)).toThrow(
    /Missing translation/
  );
  expect(() => verifyDelivery('split', [route], assets)).toThrow(
    /minification/
  );
});

it('reports the total body ratio before rounding, separately from translation bytes', () => {
  const visits = {},
    times = {};
  for (const key of variants) {
    const fr = {
      total: { brotli: key === 'stable' ? 1543063 : 121647 },
      translations: { brotli: 15140 },
      js: { brotli: 105000 },
      requests: 16,
    };
    visits[key] = { fr, en: fr };
    times[key] = [1500, 1200, 1300];
  }
  const metrics = summarizeSplitSpa([
    { messages: 50000, routes: 150, visits, times },
  ]);
  const metric = (id) => metrics.find((m) => m.id === id);
  expect(metric('fr-total').notes).toContain('12.68×');
  expect(metric('fr-total').notes).toContain('92.1%');
  expect(metric('fr-translations').rows[0].minified).toBe(15.14);
  expect(metric('fr-time').rows[0].minified).toBe(1300);
  expect(metric('fr-time').rows[0].p90.minified).toBe(1500);
});

it('skips this track when browser measurements are disabled', async () => {
  const track = await runSplitSpaTrack({ playwrightDir: null });
  expect(track.metrics).toEqual([]);
  expect(track.caveats[0]).toMatch(/Skipped/);
});
