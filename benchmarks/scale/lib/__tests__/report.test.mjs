import { expect, it } from 'vitest';
import { markdownReport, reportRows } from '../runner/report.mjs';

function bySide(value) {
  return { base: value, head: value };
}

function results({
  sources = bySide({ sha: 'a'.repeat(40) }),
  latency = [],
  html = bySide({}),
  clientJs = bySide({ total: {}, routes: {} }),
}) {
  return {
    meta: { env: {} },
    sources,
    manifests: bySide({ counts: {}, locales: [] }),
    correctness: bySide({ checks: [] }),
    build: bySide({ phases: {} }),
    clientJs,
    html,
    latency,
    memory: bySide({}),
  };
}

it.each([
  [
    'light fr: 10 of 10 responses had status 500, expected 200',
    {
      servedLang: { base: 'fr', head: 'fr' },
      head: { statuses: { 500: 10 }, unexpectedCount: 10 },
    },
  ],
  [
    'light fr: /a served lang "en", expected fr',
    { servedLang: { base: 'fr', head: 'en' } },
  ],
  [
    'light fr: /a renders route "/", expected /a',
    {
      servedLang: { base: 'fr', head: 'fr' },
      servedRoute: { base: '/a', head: '/' },
    },
  ],
])('reports a failed scenario without its timings: %s', (message, failure) => {
  const timing = { p50: 2 };
  const failed = results({
    latency: [
      {
        name: 'light fr',
        locale: 'fr',
        route: '/a',
        expectStatus: 200,
        pathBySide: { head: '/a' },
        base: timing,
        servedLang: failure.servedLang,
        servedRoute: failure.servedRoute ?? { base: '/a', head: '/a' },
        head: { ...timing, ...failure.head },
      },
    ],
  });
  const row = reportRows(failed).find(
    (candidate) => candidate.metric === 'light fr p50'
  );
  expect([row.base, row.head]).toEqual([2, undefined]);
  expect(markdownReport(failed)).toContain(
    `Correctness: base passed, head FAILED (${message}).`
  );
});

it('notes an SWC plugin that was not built instead of comparing hashes', () => {
  const sources = {
    base: { sha: 'a'.repeat(40), swcPlugin: { sourceTree: 'tree-a' } },
    head: { sha: 'b'.repeat(40), swcPlugin: { sourceTree: 'tree-b' } },
  };
  expect(markdownReport(results({ sources }))).toContain(
    'The SWC plugin was not built for base and head, so its builds were not compared.'
  );
});

it.each([
  ['heavyStatic fr document /fr/a: status 500', { status: 500 }],
  [
    'heavyStatic fr document /fr/a: served lang "en", expected fr',
    { lang: 'en' },
  ],
  [
    'heavyStatic fr document /fr/a: layout canary is not in fr',
    { translated: false },
  ],
  [
    'heavyStatic fr document /fr/a: renders route "/", expected /a',
    { servedRoute: '/' },
  ],
])('reports a failed document without its size: %s', (message, failure) => {
  const page = {
    path: '/fr/a',
    status: 200,
    raw: 4096,
    locale: 'fr',
    lang: 'fr',
    route: '/a',
    servedRoute: '/a',
  };
  const failed = results({
    html: {
      base: { 'heavyStatic fr': page },
      head: { 'heavyStatic fr': { ...page, ...failure } },
    },
  });
  const row = reportRows(failed).find(
    (candidate) => candidate.metric === 'HTML heavyStatic fr (raw)'
  );
  expect([row.base, row.head]).toEqual([4096, undefined]);
  expect(markdownReport(failed)).toContain(`head FAILED (${message})`);
});

const home = (path, lang) => ({
  path,
  status: 200,
  lang,
  servedRoute: '/',
  translated: true,
});

it.each([
  [
    'middleware redirect / (Accept-Language fr): / redirects to /en: served lang "en", expected fr',
    'fr',
    { status: 307, location: '/en', final: home('/en', 'en') },
    undefined,
  ],
  [
    'Head serves / (Accept-Language fr) as the en home page without redirecting, so its redirect timing is not compared.',
    'en',
    { status: 200, final: home('/', 'en') },
    undefined,
  ],
  [
    'Correctness: base passed, head passed.',
    'fr',
    { status: 307, location: '/fr/accueil', final: home('/fr/accueil', 'fr') },
    2,
  ],
  [
    'Head ends / (Accept-Language fr) at the fr home page; its landing locale is not checked because the benchmark does not model routeOverrides.',
    undefined,
    { status: 307, location: '/fr', final: home('/fr', 'fr') },
    2,
  ],
])(
  'checks where the middleware sends each side: %s',
  (text, locale, entry, headP50) => {
    const checked = results({
      latency: [
        {
          name: 'middleware redirect / (Accept-Language fr)',
          path: '/',
          headers: { 'accept-language': 'fr' },
          entryLocale: { base: 'fr', head: locale },
          entryUnmodeled: { base: [], head: locale ? [] : ['routeOverrides'] },
          configuredLocales: ['en', 'fr'],
          entry: {
            base: { status: 307, location: '/fr', final: home('/fr', 'fr') },
            head: entry,
          },
          base: { p50: 1 },
          head: { p50: 2 },
        },
      ],
    });
    const row = reportRows(checked).find(
      (candidate) =>
        candidate.metric === 'middleware redirect / (Accept-Language fr) p50'
    );
    expect([row.base, row.head]).toEqual([1, headP50]);
    expect(markdownReport(checked)).toContain(text);
  }
);

it('reports first-load JS with a missing script as failed, not as its size', () => {
  const route = { path: '/a', status: 200, raw: 4096, missing: [] };
  const failed = results({
    clientJs: {
      base: { total: {}, routes: { heavyDynamic: route } },
      head: {
        total: {},
        routes: {
          heavyDynamic: {
            ...route,
            raw: 0,
            missing: ['/_next/static/chunks/app.js'],
          },
        },
      },
    },
  });
  const row = reportRows(failed).find(
    (candidate) => candidate.metric === 'First-load JS heavyDynamic (raw)'
  );
  expect([row.base, row.head]).toEqual([4096, undefined]);
  expect(markdownReport(failed)).toContain(
    'head FAILED (first-load JS heavyDynamic /a: missing /_next/static/chunks/app.js)'
  );
});
