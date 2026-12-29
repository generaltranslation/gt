import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { generateApp } from './lib/generate-app.mjs';
import { generateTranslations } from './lib/translations.mjs';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { manualSegments } from './lib/manual-segments.mjs';
import { measurePage, checkRendered } from './lib/segment-payload.mjs';
import { installedVersion, nextBin } from './lib/runner/app.mjs';
import { firstLoadJs } from './lib/runner/assets.mjs';
import { freePort, request } from './lib/runner/http.mjs';
import { measureLatency } from './lib/runner/latency.mjs';
import { installSignalHandlers, log, run } from './lib/runner/proc.mjs';
import { startServer } from './lib/runner/server.mjs';
import { median } from './lib/runner/stats.mjs';

const root = resolve(import.meta.dirname, '../..');
const fixture = join(root, 'tests/apps/next-app-router');
const cliPath = join(root, 'packages/javascript/cli/dist/main.js');
const profiles = {
  '1k': {
    sections: 4,
    routes: 30,
    components: 60,
    catalogEntries: 250,
    catalogSize: 50,
    layoutEntries: 40,
    articleRoute: '/projects/project-rules',
    destination: '/dashboard/pulse-exports',
  },
  '5k': {
    sections: 6,
    routes: 40,
    components: 340,
    catalogEntries: 1400,
    catalogSize: 100,
    layoutEntries: 80,
    articleRoute: '/billing/coupon-drafts',
    destination: '/dashboard/widget-templates',
  },
  '15k': {
    sections: 8,
    routes: 40,
    components: 1170,
    catalogEntries: 4000,
    catalogSize: 200,
    layoutEntries: 120,
    articleRoute: '/reports/snapshot-trends',
    destination: '/analytics/cohort-archive',
  },
};
function readOptions() {
  try {
    const { values } = parseArgs({
      options: {
        profile: { type: 'string', default: '15k' },
        requests: { type: 'string', default: '0' },
        browser: { type: 'boolean', default: false },
      },
    });
    if (!Object.hasOwn(profiles, values.profile)) {
      throw new Error('Choose --profile 1k, 5k or 15k');
    }
    const requests = Number(values.requests);
    if (!/^\d+$/.test(values.requests) || !Number.isSafeInteger(requests)) {
      throw new Error('Set --requests to a nonnegative integer');
    }
    return { name: values.profile, requests, browser: values.browser };
  } catch (error) {
    console.error(
      createDiagnosticMessage({
        source: 'gt-scale-benchmarks',
        severity: 'Error',
        whatHappened: 'Invalid segment benchmark options',
        fix: error.message,
      })
    );
    process.exit(1);
  }
}

const { name, requests, browser } = readOptions();
const { articleRoute, destination, ...shape } = profiles[name];
const profile = {
  ...shape,
  name: 's' + name,
  locales: 2,
  clientComponentRatio: 0.6,
  dynamicRouteRatio: 0.9,
  entriesPerComponent: name === '1k' ? [5, 12] : [6, 14],
  entriesPerPage: name === '1k' ? [6, 12] : [8, 16],
  componentsPerPage: name === '1k' ? [5, 10] : [8, 16],
};
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const segmentImport =
  "import { GTSegment } from 'gt-next/experimental/chunks';\n";
const manualImport =
  "import { GTSegment } from 'gt-next';\nimport translations from './segment.json';\n";

function configure(app, arm, manual) {
  const split = arm === 'auto';
  const imports = split ? segmentImport : manual ? manualImport : '';
  const boundary = (id) =>
    split
      ? '<GTSegment id="' + id + '">'
      : '<GTSegment translations={translations as React.ComponentProps<typeof GTSegment>["translations"]}>';
  const write = (path, text) => writeFileSync(join(app, path), text);
  const read = (path) => readFileSync(join(app, path), 'utf8');
  symlinkSync(
    join(fixture, 'node_modules'),
    join(app, 'node_modules'),
    'junction'
  );
  // The plugin requires app/layout above the generated [locale] routes.
  write(
    'getLocale.ts',
    "export async function getLocale() { return 'fr'; }\nexport default getLocale;\n"
  );
  if (manual) manual('app/layout.tsx');
  const inner =
    arm === 'full'
      ? '<GTProvider>{children}</GTProvider>'
      : '<GTProvider disableProviderStreaming>' +
        boundary('HOISTED') +
        '{children}</GTSegment></GTProvider>';
  write(
    'app/layout.tsx',
    imports +
      `
import { GTProvider } from 'gt-next';
export default function Root({ children }: { children: React.ReactNode }) {
 return <html lang="fr"><body>
   ${inner}
 </body></html>;
}`
  );
  const layout = 'app/[locale]/layout.tsx';
  const source = read(layout);
  const shell = source.split('<GTProvider>')[1]?.split('</GTProvider>')[0];
  assert(shell?.includes('{children}'), 'Scale layout template changed');
  write(
    layout,
    source.slice(0, source.indexOf('export function generateStaticParams')) +
      `
export function generateStaticParams() { return [{ locale: 'fr' }]; }
export default function Shell({ children }: { children: ReactNode }) {
 return (${shell});
}`
  );
  write(
    'next.config.ts',
    `
import { PHASE_PRODUCTION_BUILD } from 'next/constants.js';
import { withGTConfig } from 'gt-next/config';
${split ? "import { withTranslationChunks } from 'gt-next/experimental/config';" : ''}
export default function config(phase: string) {
 const base = withGTConfig({ generateBuildId: async () => 'scale-benchmark', turbopack: { root: ${JSON.stringify(root)} }, experimental: { cpus: 4 } });
 ${split ? "if (phase === PHASE_PRODUCTION_BUILD) return withTranslationChunks(base, { manifestPath: '.gt/manifest.json' });" : ''}
 return base;
}`
  );
  const pages = readdirSync(join(app, 'app'), { recursive: true })
    .filter((file) => file.endsWith('page.tsx'))
    .sort();
  assert.equal(pages.length, profile.routes);
  return pages.map((file) => {
    const path = 'app/' + file.split(sep).join('/');
    const id = path.slice(0, -4);
    const route = id.slice('app/[locale]'.length, -'/page'.length) || '/';
    if (arm !== 'full') {
      if (manual) manual(path);
      const src = read(path);
      const match = src.match(/  return \(\n([\s\S]*)\n  \);\n}\s*$/);
      assert(match, 'Unexpected generated page ' + path);
      write(
        path,
        imports +
          src.slice(0, match.index) +
          `  return (${boundary(id)}\n${match[1]}\n  </GTSegment>);\n}\n`
      );
    }
    return { route, id };
  });
}

function jsonTables(app, pages) {
  const tables = { HOISTED: json(join(app, 'app/segment.json')) };
  for (const { id } of pages)
    tables[id] = json(join(app, dirname(id), 'segment.json'));
  return tables;
}

const pathFor = (route) => (route === '/' ? '/fr' : '/fr' + route);
async function compare(servers, { route, id }, catalog, tables, expected) {
  const result = { route };
  let first;
  for (const [arm, server] of Object.entries(servers)) {
    const response = await request(server.origin + pathFor(route));
    assert.equal(response.status, 200, route);
    const { rendered, keys, translations, html } = measurePage(
      response.body.toString(),
      route,
      catalog,
      expected
    );
    if (arm === 'full') {
      assert.equal(keys.size, Object.keys(catalog).length);
      first = rendered;
    } else {
      checkRendered(rendered, first, arm + ' ' + route);
      const { HOISTED, [id]: page } = tables[arm];
      assert.deepEqual(
        keys,
        new Set([...Object.keys(HOISTED), ...Object.keys(page)]),
        arm + ' ' + route
      );
    }
    result[arm] = { keys: keys.size, translations, html };
    if (route === articleRoute) {
      const { raw, gzip, missing } = firstLoadJs(
        server.appDir,
        response.body.toString()
      );
      assert.deepEqual(missing, []);
      result[arm].scripts = { raw, gzip };
    }
    if (arm !== 'full') {
      const baseline = result.full;
      result[arm].saved = {
        keys: baseline.keys - keys.size,
        translationBytes: baseline.translations.raw - translations.raw,
        translationGzipBytes: baseline.translations.gzip - translations.gzip,
        htmlGzipBytes: baseline.html.gzip - html.gzip,
      };
    }
  }
  return result;
}

async function benchmark(work, servers) {
  const full = join(work, 'full');
  const auto = join(work, 'auto');
  const manifest = await generateApp({
    profile,
    seed: 1,
    outDir: full,
    gtNextVersion: 'workspace:*',
  });
  const translations = await generateTranslations({ appDir: full, cliPath });
  assert.equal(translations.entries, manifest.counts.plannedEntries);
  const catalog = json(join(full, 'public/_gt/fr.json'));
  const manual = join(work, 'manual');
  for (const dir of [auto, manual]) cpSync(full, dir, { recursive: true });
  configure(full, 'full', undefined);
  const pages = configure(auto, 'auto', undefined);
  await run(process.execPath, [cliPath, 'extract', '-o', '.gt/manifest.json'], {
    cwd: auto,
  });
  const scan = json(join(auto, '.gt/manifest.json'));
  assert.equal(scan.incomplete, false);
  assert.deepEqual(
    new Set(scan.files.flatMap((f) => f.sites.flatMap((s) => s.hashes))),
    new Set(Object.keys(catalog))
  );
  configure(
    manual,
    'manual',
    manualSegments(auto, manual, scan.files, catalog)
  );
  for (const [arm, appDir] of Object.entries({ full, auto, manual })) {
    log('Building ' + name + ' ' + arm);
    await run(process.execPath, [nextBin(appDir), 'build', '--turbopack'], {
      cwd: appDir,
      env: { NEXT_TELEMETRY_DISABLED: '1' },
    });
    const server = await startServer({
      appDir,
      port: await freePort(),
      logFile: join(work, arm + '.log'),
    });
    servers[arm] = { ...server, appDir };
  }
  const dir = join(auto, '.next/server');
  const { fr } = json(join(dir, 'gt-chunks.json'));
  const { tables: automatic, imports } = json(
    join(dir, 'gt-chunks', fr + '.json')
  );
  const tables = { auto: automatic, manual: jsonTables(manual, pages) };
  assert.deepEqual(imports, {});
  const deferred = new Set(
    scan.files.flatMap(({ sites }) =>
      sites
        .filter((site) => site.kind === 'deferred')
        .flatMap((site) => site.hashes)
    )
  );
  for (const hash of deferred)
    assert(
      Object.hasOwn(automatic.HOISTED, hash),
      'Deferred message left the shared table'
    );
  const results = [];
  for (const page of pages) {
    const { server, client, page: canary } = translations.pseudo.fr;
    const expected = {
      server,
      client,
      page: page.route === manifest.routes.heavyDynamic ? canary : undefined,
    };
    results.push(await compare(servers, page, catalog, tables, expected));
  }
  const article = results.find((p) => p.route === articleRoute);
  assert(article);
  const latency = requests
    ? await measureLatency({
        servers,
        scenario: {
          path: pathFor(articleRoute),
          expectStatus: 200,
          headers: { 'Accept-Encoding': 'gzip', 'Accept-Language': 'fr' },
        },
        requests,
        warmup: 30,
      })
    : undefined;
  if (latency)
    for (const result of Object.values(latency))
      assert.equal(result.unexpectedCount, 0);
  const saved = results.map((r) => r.auto.saved.translationGzipBytes);
  let navigation;
  if (browser) {
    const { navigation: measureNavigation } =
      await import('./lib/segment-browser.mjs');
    navigation = await measureNavigation(
      servers,
      pathFor(articleRoute),
      pathFor(destination)
    );
  }
  return {
    profile: name,
    seed: 1,
    node: process.version,
    next: installedVersion(fixture, 'next'),
    react: installedVersion(fixture, 'react'),
    gtNext: installedVersion(fixture, 'gt-next'),
    counts: manifest.counts,
    hoisted: Object.keys(automatic.HOISTED).length,
    deferred: deferred.size,
    navigation,
    article,
    translationGzipBytesSaved: {
      min: Math.min(...saved),
      median: median(saved),
      max: Math.max(...saved),
    },
    latency,
    results,
  };
}

installSignalHandlers();
const workspace = join(import.meta.dirname, '.work');
mkdirSync(workspace, { recursive: true });
const work = mkdtempSync(join(workspace, 'segments-'));
const servers = {};
try {
  const report = await benchmark(work, servers);
  const output = join(
    import.meta.dirname,
    'results',
    'segments-' + name + '.json'
  );
  mkdirSync(join(import.meta.dirname, 'results'), { recursive: true });
  writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  const { article, translationGzipBytesSaved, navigation, latency } = report;
  log(
    JSON.stringify(
      {
        article,
        translationGzipBytesSaved,
        navigation,
        latency:
          latency &&
          Object.fromEntries(
            Object.entries(latency).map(([arm, { p50, p95 }]) => [
              arm,
              { p50, p95 },
            ])
          ),
      },
      null,
      2
    )
  );
  log('Per-route results: ' + output);
} finally {
  await Promise.all(Object.values(servers).map((server) => server.stop()));
  rmSync(work, { recursive: true, force: true });
}
