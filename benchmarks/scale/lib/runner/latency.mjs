import { createAgent, request } from './http.mjs';
import { summarize } from './stats.mjs';

const BATCH_SIZE = 10;

async function runBatch(server, scenario, agent, count, sink) {
  const path = scenario.pathBySide?.[server.side] ?? scenario.path;
  for (let i = 0; i < count; i += 1) {
    const response = await request(`${server.origin}${path}`, {
      agent,
      headers: scenario.headers,
    });
    sink.statuses[response.status] = (sink.statuses[response.status] ?? 0) + 1;
    sink.samples?.push(response.ms);
    const expectStatus =
      scenario.expectStatusBySide?.[server.side] ?? scenario.expectStatus;
    if (response.status !== expectStatus) {
      sink.unexpected.push({
        status: response.status,
        location: response.headers.location,
      });
    }
  }
}

async function interleave(servers, scenario, agents, total, sinks) {
  const sides = Object.keys(servers);
  for (let done = 0, batch = 0; done < total; done += BATCH_SIZE, batch += 1) {
    const count = Math.min(BATCH_SIZE, total - done);
    const order = batch % 2 === 0 ? sides : [...sides].reverse();
    for (const side of order) {
      await runBatch(servers[side], scenario, agents[side], count, sinks[side]);
    }
  }
}

export async function measureLatency({ servers, scenario, requests, warmup }) {
  const sides = Object.keys(servers);
  const agents = Object.fromEntries(sides.map((side) => [side, createAgent()]));
  const warm = Object.fromEntries(
    sides.map((side) => [side, { statuses: {}, unexpected: [] }])
  );
  const measured = Object.fromEntries(
    sides.map((side) => [side, { statuses: {}, unexpected: [], samples: [] }])
  );
  await interleave(servers, scenario, agents, warmup, warm);
  await interleave(servers, scenario, agents, requests, measured);
  for (const agent of Object.values(agents)) agent.destroy();
  return Object.fromEntries(
    sides.map((side) => [
      side,
      {
        ...summarize(measured[side].samples),
        statuses: measured[side].statuses,
        unexpected: measured[side].unexpected.slice(0, 5),
        unexpectedCount: measured[side].unexpected.length,
        samples: measured[side].samples,
      },
    ])
  );
}

export function latencyScenarios({ manifest, routes, assetPaths }) {
  const { defaultLocale, locales } = manifest;
  const first = locales[0];
  const last = locales.length > 1 ? locales[locales.length - 1] : undefined;
  const localized = (locale, path) => `/${locale}${path === '/' ? '' : path}`;
  const lang = (locale) => ({ 'accept-language': locale });
  const scenarios = [
    {
      name: `heavyDynamic ${defaultLocale}`,
      locale: defaultLocale,
      route: routes.heavyDynamic,
      path: routes.heavyDynamic,
      headers: lang(defaultLocale),
      expectStatus: 200,
    },
    {
      name: `heavyDynamic ${first}`,
      locale: first,
      route: routes.heavyDynamic,
      path: localized(first, routes.heavyDynamic),
      headers: lang(first),
      expectStatus: 200,
    },
  ];
  if (last) {
    scenarios.push({
      name: `heavyDynamic ${last}`,
      locale: last,
      route: routes.heavyDynamic,
      path: localized(last, routes.heavyDynamic),
      headers: lang(last),
      expectStatus: 200,
    });
  }
  scenarios.push(
    {
      name: `heavyStatic ${defaultLocale}`,
      locale: defaultLocale,
      route: routes.heavyStatic,
      path: routes.heavyStatic,
      headers: lang(defaultLocale),
      expectStatus: 200,
      staticPage: true,
    },
    {
      name: `light ${first}`,
      locale: first,
      route: routes.light,
      path: localized(first, routes.light),
      headers: lang(first),
      expectStatus: 200,
    },
    {
      name: `middleware redirect / (Accept-Language ${first})`,
      path: '/',
      headers: lang(first),
      expectStatus: 307,
      middleware: true,
    }
  );
  if (assetPaths) {
    scenarios.push({
      name: 'static asset (bypasses middleware)',
      path: assetPaths.base,
      pathBySide: assetPaths,
      headers: {},
      expectStatus: 200,
      staticAsset: true,
    });
  }
  return scenarios;
}
