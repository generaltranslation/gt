import {
  isScenarioFailed,
  middlewareEntry,
  pageProblem,
  sideFailures,
} from './correctness.mjs';
import { pctChange } from './stats.mjs';

const formatters = {
  ms: (value) => `${value.toFixed(value >= 100 ? 0 : 1)} ms`,
  s: (value) => `${(value / 1000).toFixed(2)} s`,
  bytes: (value) =>
    value >= 1024 ** 3
      ? `${(value / 1024 ** 3).toFixed(2)} GB`
      : value >= 1024 ** 2
        ? `${(value / 1024 ** 2).toFixed(1)} MB`
        : `${(value / 1024).toFixed(1)} KB`,
  count: (value) => String(value),
};

function format(value, unit) {
  return typeof value === 'number' ? formatters[unit](value) : 'n/a';
}

function formatDelta(base, head) {
  const delta = pctChange(base, head);
  if (delta === undefined) return 'n/a';
  return `${delta > 0 ? '+' : ''}${delta.toFixed(1)}%`;
}

const timingNoise = { ms: 5, s: 5 };
const p95Noise = 10;

export function isNotableRow({ base, head, noise }) {
  const delta = pctChange(base, head);
  if (delta === undefined) return true;
  return noise === 0 ? base !== head : Math.abs(delta) >= noise;
}

function served(page) {
  return page && !pageProblem(page) ? page : undefined;
}

function sizeRows(label, base, head) {
  return ['raw', 'gzip', 'brotli'].map((kind) => [
    `${label} (${kind})`,
    base?.[kind],
    head?.[kind],
    'bytes',
  ]);
}

export function reportRows(results) {
  const rows = [];
  const section = (title) => rows.push({ section: title });
  const add = (metric, base, head, unit, noise = timingNoise[unit] ?? 0) =>
    rows.push({ metric, base, head, unit, noise });

  section('Build (`next build`, median)');
  const build = results.build;
  add('Wall time', build.base.wallMs, build.head.wallMs, 's');
  add(
    'Peak RSS (process tree)',
    build.base.peakRssBytes,
    build.head.peakRssBytes,
    'bytes',
    timingNoise.ms
  );
  const phaseNames = new Set([
    ...Object.keys(build.base.phases),
    ...Object.keys(build.head.phases),
  ]);
  for (const phase of phaseNames) {
    add(
      `Phase: ${phase.replace(/Ms$/, '')}`,
      build.base.phases[phase],
      build.head.phases[phase],
      's'
    );
  }

  section('Client JS');
  const js = results.clientJs;
  add(
    '`.next/static` JS files',
    js.base.total.files,
    js.head.total.files,
    'count'
  );
  for (const row of sizeRows(
    '`.next/static` JS total',
    js.base.total,
    js.head.total
  ))
    add(...row);
  for (const route of Object.keys(js.base.routes)) {
    for (const row of sizeRows(
      `First-load JS ${route}`,
      served(js.base.routes[route]),
      served(js.head.routes[route])
    )) {
      add(...row);
    }
  }

  section('HTML documents');
  for (const name of Object.keys(results.html.base)) {
    for (const row of sizeRows(
      `HTML ${name}`,
      served(results.html.base[name]),
      served(results.html.head[name])
    ).slice(0, 2)) {
      add(...row);
    }
  }

  section(
    `Server latency (${results.meta.requests} requests, ${results.meta.warmup} warm-up)`
  );
  for (const scenario of results.latency) {
    const timing = (side, stat) =>
      isScenarioFailed(scenario, side) ||
      middlewareEntry(scenario, side).redirects === false
        ? undefined
        : scenario[side][stat];
    for (const stat of ['p50', 'p95', 'mean']) {
      add(
        `${scenario.name} ${stat}`,
        timing('base', stat),
        timing('head', stat),
        'ms',
        stat === 'p95' ? p95Noise : timingNoise.ms
      );
    }
  }
  if (results.middleware) {
    add(
      'heavyStatic p50 minus static asset p50',
      results.middleware.base.staticPageMinusAssetP50,
      results.middleware.head.staticPageMinusAssetP50,
      'ms'
    );
  }

  section('Server memory (`next start` process tree RSS)');
  const memory = results.memory;
  add(
    'After readiness',
    memory.base.afterReadyBytes,
    memory.head.afterReadyBytes,
    'bytes',
    timingNoise.ms
  );
  add(
    'Peak during latency run',
    memory.base.peakDuringLatencyBytes,
    memory.head.peakDuringLatencyBytes,
    'bytes',
    timingNoise.ms
  );
  add(
    'After latency run',
    memory.base.afterRunBytes,
    memory.head.afterRunBytes,
    'bytes',
    timingNoise.ms
  );
  return rows;
}

function swcPluginNote(base, head) {
  if (!base?.sourceTree || !head?.sourceTree) return undefined;
  if (base.sourceTree === head.sourceTree) return undefined;
  const unbuilt = [
    ...(base.wasmSha256 ? [] : ['base']),
    ...(head.wasmSha256 ? [] : ['head']),
  ];
  if (unbuilt.length > 0) {
    return `The SWC plugin was not built for ${unbuilt.join(' and ')}, so its builds were not compared.`;
  }
  if (base.wasmSha256 === head.wasmSha256) {
    return `Warning: base and head packed the same SWC plugin (sha256 ${base.wasmSha256.slice(0, 12)}) although \`packages/next/swc-plugin\` differs between them.`;
  }
  return undefined;
}

export function markdownReport(results) {
  const { meta, sources, manifests } = results;
  const outcome = (side) => {
    const failures = sideFailures(results, side);
    return failures.length ? `FAILED (${failures.join('; ')})` : 'passed';
  };
  const lines = [
    `## Scale benchmark: ${meta.profile}`,
    '',
    `Base \`${sources.base.ref}\` (${sources.base.sha.slice(0, 12)}${sources.base.dirty ? ', dirty' : ''}) vs head \`${sources.head.ref}\` (${sources.head.sha.slice(0, 12)}${sources.head.dirty ? ', dirty' : ''}). ` +
      `${manifests.base.counts.routes} routes, ${manifests.base.counts.components} components, ${manifests.base.locales.length + 1} locales, ` +
      `${manifests.base.translations?.entries ?? '?'} / ${manifests.head.translations?.entries ?? '?'} translation entries (base / head).`,
    ...['base', 'head']
      .filter((side) => sources[side].gtConfig)
      .map(
        (side) =>
          `${side === 'base' ? 'Base' : 'Head'} \`withGTConfig()\` options: \`${JSON.stringify(sources[side].gtConfig)}\`.`
      ),
    ...[
      swcPluginNote(sources.base.swcPlugin, sources.head.swcPlugin),
      ...results.latency.flatMap((scenario) =>
        ['base', 'head'].flatMap((side) => {
          const entry = middlewareEntry(scenario, side);
          const name = side === 'base' ? 'Base' : 'Head';
          const request = `${scenario.path} (Accept-Language ${scenario.headers?.['accept-language']})`;
          return [
            entry.unchecked &&
              `${name} ends ${request} at the ${entry.locale} home page; its landing locale is not checked because the benchmark does not model ${scenario.entryUnmodeled[side].join(', ')}.`,
            entry.redirects === false &&
              `${name} serves ${request} as the ${entry.locale} home page without redirecting, so its redirect timing is not compared.`,
          ];
        })
      ),
    ].filter(Boolean),
    '',
    `Correctness: base ${outcome('base')}, head ${outcome('head')}.`,
    '',
    '| Metric | Base | Head | Δ% |',
    '| --- | ---: | ---: | ---: |',
  ];
  let section;
  let shown = 0;
  let omitted = 0;
  for (const row of reportRows(results)) {
    if (row.section) {
      section = row.section;
    } else if (row.base === undefined && row.head === undefined) {
      continue;
    } else if (!isNotableRow(row)) {
      omitted++;
    } else {
      shown++;
      if (section) {
        lines.push(`| **${section}** | | | |`);
        section = undefined;
      }
      lines.push(
        `| ${row.metric} | ${format(row.base, row.unit)} | ${format(row.head, row.unit)} | ${formatDelta(row.base, row.head)} |`
      );
    }
  }
  if (shown === 0) {
    lines.splice(-2, 2, 'No metric changed beyond noise.');
  }
  lines.push(
    '',
    `Timings and RSS vary run to run on shared machines, so deltas under ${timingNoise.ms}% (p95 under ${p95Noise}%) are not shown; byte counts are deterministic, so any change is. ${omitted} unchanged or within-noise metrics are omitted; the JSON results hold every metric. ${meta.env.cpuCount} × ${meta.env.cpuModel}, ${formatters.bytes(meta.env.totalMemBytes)} RAM, Node ${meta.env.node}, ${meta.env.os}.`,
    ''
  );
  return lines.join('\n');
}
