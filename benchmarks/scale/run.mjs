import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, arch, totalmem } from 'node:os';
import { join, resolve } from 'node:path';
import { generateApp } from './lib/generate-app.mjs';
import { parseOverrides, resolveProfile } from './lib/profiles.mjs';
import { generateTranslations } from './lib/translations.mjs';
import {
  copyTemplate,
  installApp,
  installedVersion,
  pinPackedClosure,
  readManifest,
  setGTConfigOptions,
} from './lib/runner/app.mjs';
import { USAGE, parseRunnerArgs } from './lib/runner/args.mjs';
import {
  compressedSizes,
  firstLoadJs,
  firstStaticChunk,
  staticJsTotals,
} from './lib/runner/assets.mjs';
import { measureBuild } from './lib/runner/build.mjs';
import {
  checkCanaries,
  expectedEntryLocale,
  isScenarioFailed,
  unmodeledRoutingOptions,
  sideFailures,
} from './lib/runner/correctness.mjs';
import { documentInfo } from './lib/runner/html.mjs';
import {
  createAgent,
  followRedirect,
  freePort,
  request,
} from './lib/runner/http.mjs';
import { latencyScenarios, measureLatency } from './lib/runner/latency.mjs';
import {
  capture,
  installSignalHandlers,
  killAll,
  log,
  sampleRss,
  treeRss,
} from './lib/runner/proc.mjs';
import { markdownReport } from './lib/runner/report.mjs';
import { startServer } from './lib/runner/server.mjs';
import {
  prepareSource,
  removeWorktree,
  resolveSource,
} from './lib/runner/source.mjs';
import { median } from './lib/runner/stats.mjs';

const SIDES = ['base', 'head'];
const ROUTE_KINDS = ['heavyDynamic', 'heavyStatic', 'light'];

const args = parseRunnerArgs(process.argv.slice(2));
if (args.help) {
  log(USAGE);
  process.exit(0);
}
installSignalHandlers();

const repoRoot = await capture(
  'git',
  ['rev-parse', '--show-toplevel'],
  process.cwd()
);
const workDir = resolve(args.workDir);
const outDir = resolve(args.out);
const profile = resolveProfile(args.profile, parseOverrides(args.set));
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const logDir = join(workDir, 'logs', stamp);
mkdirSync(logDir, { recursive: true });
const timings = {};

async function phase(name, fn) {
  log(`\n=== ${name} ===`);
  const start = performance.now();
  try {
    return await fn();
  } finally {
    timings[name] = performance.now() - start;
    log(`  done in ${(timings[name] / 1000).toFixed(1)} s`);
  }
}

function bySide(fn) {
  return Object.fromEntries(SIDES.map((side) => [side, fn(side)]));
}

async function bySideAsync(fn) {
  const out = {};
  for (const side of SIDES) out[side] = await fn(side);
  return out;
}

const localized = (locale, path) => `/${locale}${path === '/' ? '' : path}`;

async function main() {
  log(`Logs: ${logDir}`);
  const refs = {
    base: await resolveSource(repoRoot, args.base),
    head: await resolveSource(repoRoot, args.head),
  };

  const prepared = new Map();
  const seedDirs = [repoRoot];
  for (const side of SIDES) {
    const source = refs[side];
    if (prepared.has(source.id)) continue;
    const result = await phase(
      `Prepare ${side} source: ${source.ref} @ ${source.sha.slice(0, 12)}`,
      () =>
        prepareSource({
          repoRoot,
          workDir,
          source,
          skipBuildPackages: args.skipBuildPackages,
          seedDirs,
          logDir,
        })
    );
    prepared.set(source.id, result);
    seedDirs.push(result.dir);
  }
  const sources = bySide((side) => ({
    ...prepared.get(refs[side].id),
    ref: refs[side].ref,
  }));

  const appsDir = join(workDir, 'apps');
  const templateDir = join(appsDir, `${profile.name}-template`);
  const apps = bySide((side) => join(appsDir, `${profile.name}-${side}`));
  await phase('Generate app template', async () => {
    rmSync(templateDir, { recursive: true, force: true });
    const gtNext = sources.base.packed.find((pkg) => pkg.name === 'gt-next');
    await generateApp({
      profile,
      seed: args.seed,
      outDir: templateDir,
      gtNextVersion: gtNext.version,
    });
  });

  let baseLockfile;
  for (const side of SIDES) {
    await phase(`Install ${side} app`, async () => {
      copyTemplate(templateDir, apps[side]);
      pinPackedClosure(apps[side], sources[side].packed);
      if (args.gtConfig[side]) {
        setGTConfigOptions(apps[side], args.gtConfig[side]);
      }
      const lockfile = await installApp(apps[side], {
        lockfileFrom: baseLockfile,
        logFile: join(logDir, `install-${side}.log`),
      });
      baseLockfile ??= lockfile;
    });
    await phase(`Generate ${side} translations`, () =>
      generateTranslations({
        appDir: apps[side],
        cliPath: sources[side].cliPath,
        log: (message) => log(`  ${message}`),
      })
    );
  }
  const manifests = bySide((side) => readManifest(apps[side]));
  const routes = { ...manifests.base.routes, ...args.routes };

  const buildRuns = [];
  for (let run = 0; run < args.buildRuns; run += 1) {
    const order = run % 2 === 0 ? SIDES : [...SIDES].reverse();
    const entry = { order };
    for (const side of order) {
      entry[side] = await phase(
        `next build ${side} (run ${run + 1}/${args.buildRuns})`,
        () =>
          measureBuild(apps[side], join(logDir, `build-${side}-${run + 1}.log`))
      );
    }
    buildRuns.push(entry);
  }
  const build = bySide((side) => {
    const runs = buildRuns.map((entry) => entry[side]);
    const phaseNames = new Set(runs.flatMap((r) => Object.keys(r.phases)));
    return {
      wallMs: median(runs.map((r) => r.wallMs)),
      peakRssBytes: median(runs.map((r) => r.peakRssBytes)),
      phases: Object.fromEntries(
        [...phaseNames].map((name) => [
          name,
          median(runs.map((r) => r.phases[name]).filter((v) => v != null)),
        ])
      ),
    };
  });

  const staticTotals = await phase('Measure .next/static JS', () =>
    bySide((side) => staticJsTotals(apps[side]))
  );

  const servers = await phase('Start servers', async () => {
    const started = await Promise.all(
      SIDES.map(async (side) =>
        startServer({
          appDir: apps[side],
          port: await freePort(),
          logFile: join(logDir, `server-${side}.log`),
        })
      )
    );
    return Object.fromEntries(
      SIDES.map((side, index) => [side, { ...started[index], side }])
    );
  });

  const { defaultLocale, locales } = manifests.base;
  const entryLocale = bySide((side) =>
    expectedEntryLocale(args.gtConfig[side] ?? {}, {
      defaultLocale,
      locales,
      requestedLocale: locales[0],
    })
  );
  const entryUnmodeled = bySide((side) =>
    unmodeledRoutingOptions(args.gtConfig[side] ?? {})
  );
  const checkLocales = [
    ...new Set([locales[0], locales[locales.length - 1]].filter(Boolean)),
  ];

  try {
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 1000));
    const afterReady = await treeRss(SIDES.map((side) => servers[side].pid));

    const resolved = bySide(() => new Map());
    const servedPage = async (side, path, headers) => {
      if (!resolved[side].has(path)) {
        const page = await followRedirect(servers[side].origin, path, {
          headers,
        });
        resolved[side].set(path, {
          path: page.path,
          ...documentInfo(page.response.body.toString('utf8')),
        });
      }
      return resolved[side].get(path);
    };

    const documents = await phase('Fetch documents and check canaries', () =>
      bySideAsync(async (side) => {
        const agent = createAgent();
        const fetchDoc = async (path, locale) => {
          const headers = { 'accept-language': locale };
          const { path: finalPath } = await servedPage(side, path, headers);
          const response = await request(
            `${servers[side].origin}${finalPath}`,
            { agent, headers }
          );
          return {
            ...response,
            path: finalPath,
            ...documentInfo(response.body.toString('utf8')),
          };
        };
        const html = {};
        const routeJs = {};
        let assetPath;
        for (const kind of ROUTE_KINDS) {
          for (const locale of [defaultLocale, locales[0]]) {
            const path =
              locale === defaultLocale
                ? routes[kind]
                : localized(locale, routes[kind]);
            const response = await fetchDoc(path, locale);
            const text = response.body.toString('utf8');
            const canary =
              locale === defaultLocale
                ? manifests[side].canaries.server
                : manifests[side].translations?.pseudo?.[locale]?.server;
            html[`${kind} ${locale}`] = {
              path: response.path,
              status: response.status,
              locale,
              lang: response.lang,
              route: routes[kind],
              servedRoute: response.servedRoute,
              translated: checkCanaries({
                html: text,
                expected: { server: canary },
                label: locale,
              })[0].found,
              nextjsCache: response.headers['x-nextjs-cache'],
              prerender: response.headers['x-nextjs-prerender'],
              ...compressedSizes(response.body),
            };
            if (locale === defaultLocale) {
              routeJs[kind] = {
                path: response.path,
                status: response.status,
                locale,
                lang: response.lang,
                route: routes[kind],
                servedRoute: response.servedRoute,
                translated: html[`${kind} ${locale}`].translated,
                ...firstLoadJs(apps[side], text),
              };
              if (kind === 'heavyStatic') assetPath = firstStaticChunk(text);
            }
          }
        }

        const checks = [];
        const canaryRoute = manifests[side].routes.heavyDynamic;
        const defaultDoc = await fetchDoc(canaryRoute, defaultLocale);
        checks.push(
          {
            label: `status ${defaultDoc.path}`,
            found: defaultDoc.status === 200,
          },
          ...checkCanaries({
            html: defaultDoc.body.toString('utf8'),
            expected: manifests[side].canaries,
            label: `${defaultLocale} ${defaultDoc.path}`,
          })
        );
        for (const locale of checkLocales) {
          const doc = await fetchDoc(localized(locale, canaryRoute), locale);
          const path = doc.path;
          const expected = manifests[side].translations?.pseudo?.[locale];
          checks.push({ label: `status ${path}`, found: doc.status === 200 });
          if (!expected) {
            checks.push({
              label: `pseudo canaries for ${locale} in manifest`,
              found: false,
            });
          } else {
            checks.push(
              ...checkCanaries({
                html: doc.body.toString('utf8'),
                expected,
                label: `${locale} ${path}`,
              })
            );
          }
        }

        const probes = {};
        const probe = async (name, headers, locale) => {
          const { origin } = servers[side];
          const response = await request(`${origin}/`, { agent, headers });
          const target =
            response.headers.location &&
            new URL(response.headers.location, `${origin}/`);
          const location =
            target &&
            (target.origin === origin
              ? `${target.pathname}${target.search}`
              : target.href);
          const final = location?.startsWith('/')
            ? await followRedirect(origin, location, { agent, headers })
            : { path: '/', response };
          const html = final.response.body.toString('utf8');
          const served = documentInfo(html);
          const canaryLocale = locale ?? served.lang;
          probes[name] = {
            status: response.status,
            location,
            final: {
              path: final.path,
              status: final.response.status,
              ...served,
              translated: checkCanaries({
                html,
                expected: {
                  server:
                    canaryLocale === defaultLocale
                      ? manifests[side].canaries.server
                      : manifests[side].translations?.pseudo?.[canaryLocale]
                          ?.server,
                },
                label: canaryLocale,
              })[0].found,
            },
          };
        };
        await probe(
          'acceptLanguage',
          { 'accept-language': locales[0] },
          entryLocale[side]
        );
        await probe(
          'cookie',
          {
            'accept-language': defaultLocale,
            cookie: `generaltranslation.locale=${locales[0]}`,
          },
          locales[0]
        );
        agent.destroy();
        for (const failed of checks.filter((check) => !check.found)) {
          log(
            `  ${side}: missing ${failed.kind ?? ''} ${failed.label} ${failed.expected ? JSON.stringify(failed.expected) : ''}`
          );
        }
        return {
          html,
          routeJs,
          assetPath,
          probes,
          correctness: { checks },
        };
      })
    );

    const scenarios = latencyScenarios({
      manifest: manifests.base,
      routes,
      assetPaths: SIDES.every((side) => documents[side].assetPath)
        ? bySide((side) => documents[side].assetPath)
        : undefined,
    });
    const entryScenario = scenarios.find((scenario) => scenario.middleware);
    entryScenario.entryLocale = entryLocale;
    entryScenario.entryUnmodeled = entryUnmodeled;
    entryScenario.configuredLocales = [defaultLocale, ...locales];
    entryScenario.entry = bySide(
      (side) => documents[side].probes.acceptLanguage
    );
    entryScenario.expectStatusBySide = bySide(
      (side) => entryScenario.entry[side].status
    );
    for (const scenario of scenarios) {
      if (scenario.middleware || scenario.staticAsset) continue;
      const pages = await bySideAsync((side) =>
        servedPage(side, scenario.path, scenario.headers)
      );
      scenario.pathBySide = bySide((side) => pages[side].path);
      scenario.servedLang = bySide((side) => pages[side].lang);
      scenario.servedRoute = bySide((side) => pages[side].servedRoute);
    }
    const pagePaths = bySide((side) => Object.fromEntries(resolved[side]));
    for (const side of SIDES) {
      for (const [path, page] of Object.entries(pagePaths[side])) {
        if (path !== page.path) {
          log(
            `  ${side}: ${path} redirects to ${page.path} (lang ${page.lang})`
          );
        }
      }
    }
    const sampler = sampleRss(
      SIDES.map((side) => servers[side].pid),
      100
    );
    const latency = [];
    for (const scenario of scenarios) {
      const result = await phase(`Latency: ${scenario.name}`, () =>
        measureLatency({
          servers,
          scenario,
          requests: args.requests,
          warmup: args.warmup,
        })
      );
      for (const side of SIDES) {
        if (result[side].unexpectedCount > 0) {
          log(
            `  ${side}: ${result[side].unexpectedCount} responses with unexpected status ${JSON.stringify(result[side].statuses)}`
          );
        }
      }
      latency.push({
        name: scenario.name,
        path: scenario.path,
        pathBySide: scenario.pathBySide,
        headers: scenario.headers,
        locale: scenario.locale,
        servedLang: scenario.servedLang,
        route: scenario.route,
        servedRoute: scenario.servedRoute,
        entryLocale: scenario.entryLocale,
        entryUnmodeled: scenario.entryUnmodeled,
        configuredLocales: scenario.configuredLocales,
        entry: scenario.entry,
        expectStatus: scenario.expectStatus,
        expectStatusBySide: scenario.expectStatusBySide,
        ...result,
      });
    }
    const { peaks, samples } = await sampler.stop();
    const afterRun = await treeRss(SIDES.map((side) => servers[side].pid));

    const staticPage = latency.find((s) => s.name.startsWith('heavyStatic'));
    const asset = latency.find((s) => s.name.startsWith('static asset'));
    const middleware = asset
      ? bySide((side) => ({
          staticPageMinusAssetP50:
            isScenarioFailed(staticPage, side) || isScenarioFailed(asset, side)
              ? undefined
              : staticPage[side].p50 - asset[side].p50,
        }))
      : undefined;

    const env = {
      node: process.version,
      os: `${platform()} ${release()} ${arch()}`,
      cpuModel: cpus()[0]?.model.trim(),
      cpuCount: cpus().length,
      totalMemBytes: totalmem(),
      pnpm: await capture('pnpm', ['--version'], repoRoot),
      next: installedVersion(apps.base, 'next'),
      ci: Boolean(process.env.CI),
    };

    return {
      meta: {
        profile: profile.name,
        resolvedProfile: profile,
        seed: args.seed,
        requests: args.requests,
        warmup: args.warmup,
        buildRuns: args.buildRuns,
        timestamp: stamp,
        env,
        routes,
        middlewareProbes: bySide((side) => documents[side].probes),
        pagePaths,
      },
      sources: bySide((side) => ({
        ref: sources[side].ref,
        sha: sources[side].sha,
        dirty: sources[side].dirty,
        dir: sources[side].dir,
        packed: sources[side].packed.map(({ name, version }) => ({
          name,
          version,
        })),
        timings: sources[side].timings,
        gtNextInstalled: installedVersion(apps[side], 'gt-next'),
        swcPlugin: sources[side].swcPlugin,
        gtConfig: args.gtConfig[side],
      })),
      manifests: bySide((side) => ({
        defaultLocale: manifests[side].defaultLocale,
        locales: manifests[side].locales,
        counts: manifests[side].counts,
        routes: manifests[side].routes,
        translations: manifests[side].translations && {
          entries: manifests[side].translations.entries,
          sourceBytes: manifests[side].translations.sourceBytes,
        },
      })),
      build: { ...build, runs: buildRuns },
      clientJs: bySide((side) => ({
        total: staticTotals[side],
        routes: documents[side].routeJs,
      })),
      html: bySide((side) => documents[side].html),
      latency,
      middleware,
      memory: bySide((side) => {
        const index = SIDES.indexOf(side);
        return {
          afterReadyBytes: afterReady[index],
          peakDuringLatencyBytes: peaks[index],
          afterRunBytes: afterRun[index],
          samplesDuringLatency: samples[index],
        };
      }),
      correctness: bySide((side) => documents[side].correctness),
    };
  } finally {
    await Promise.all(SIDES.map((side) => servers[side].stop()));
  }
}

let exitCode = 0;
try {
  const results = await main();
  results.timings = timings;
  const failures = bySide((side) => sideFailures(results, side));
  const ok = SIDES.every((side) => failures[side].length === 0);
  results.ok = ok;
  mkdirSync(outDir, { recursive: true });
  const base = join(outDir, `${profile.name}-${stamp}`);
  const markdown = markdownReport(results);
  writeFileSync(`${base}.json`, `${JSON.stringify(results, null, 2)}\n`);
  writeFileSync(`${base}.md`, markdown);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
  }
  log(`\n${markdown}`);
  log(
    `Phase timings (s): ${JSON.stringify(Object.fromEntries(Object.entries(timings).map(([k, v]) => [k, Number((v / 1000).toFixed(1))])), null, 2)}`
  );
  log(`Results: ${base}.json\n         ${base}.md`);
  if (!ok) {
    for (const side of SIDES) {
      for (const failure of failures[side]) log(`  ${side}: ${failure}`);
    }
    log('Correctness gate FAILED.');
    exitCode = 1;
  }
} catch (error) {
  process.stderr.write(`${error.stack ?? error}\n`);
  exitCode = 1;
} finally {
  killAll();
  if (args.cleanup) {
    for (const ref of [args.base, args.head]) {
      const source = await resolveSource(repoRoot, ref).catch(() => undefined);
      if (source && !source.currentCheckout) {
        await removeWorktree(repoRoot, join(workDir, 'src', source.id)).catch(
          () => undefined
        );
      }
    }
  }
}
process.exit(exitCode);
