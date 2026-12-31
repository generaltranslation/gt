import { expect, it } from 'vitest';
import {
  renderMarkdown,
  summarize,
  verdict,
  type BenchmarkSummary,
} from '../report.ts';
import type { Estimate } from '../stats.ts';
import type { Benchmark, MeasureResult } from '../types.ts';

const context = {
  base: 'base',
  head: 'head',
  rounds: 1,
  threshold: 10,
  durationMs: 0,
};

const noise: Estimate = { ratio: 1.01, low: 0.98, high: 1.04 };
const faster: Estimate = { ratio: 0.8, low: 0.75, high: 0.85 };
const slower: Estimate = { ratio: 1.05, low: 1.02, high: 1.08 };

function nodeMeasure(label: string): BenchmarkSummary['measures'][number] {
  return {
    label,
    result: {
      benchmarkId: label,
      measure: {
        kind: 'node',
        label,
        entry: `node/${label}/bench.ts`,
        operations: 1,
        operation: 'call',
      },
      rounds: [{ base: [2], head: [1] }],
    },
  };
}

function benchmark(
  title: string,
  headline: Estimate,
  measures: [string, Estimate][] = []
): BenchmarkSummary {
  return {
    id: title,
    title,
    headline,
    measures:
      measures.length > 0
        ? measures.map(([label, estimate]) => ({
            ...nodeMeasure(label),
            estimate,
          }))
        : [{ ...nodeMeasure(title), estimate: headline }],
  };
}

it('reports a node measure per operation, not per timed iteration', () => {
  const result: MeasureResult = {
    benchmarkId: 'mix',
    measure: {
      kind: 'node',
      label: 'mix',
      entry: 'node/mix/bench.ts',
      operations: 8,
      operation: 'request',
    },
    rounds: [{ base: [160], head: [160] }],
  };
  const markdown = renderMarkdown(
    [{ id: 'mix', title: 'Mix', measures: [{ label: 'mix', result }] }],
    { base: 'base', head: 'head', rounds: 1, threshold: 10, durationMs: 0 }
  );
  expect(markdown).toContain('| 20.000 µs/request | 20.000 µs/request |');
});

it('reports a 2% offset between identical installs as noise', () => {
  expect(verdict({ ratio: 0.979, low: 0.961, high: 0.995 }, 10)).toBe(
    'within noise'
  );
});

it("shows a sibling's regression when another measure of the benchmark failed", () => {
  const server = {
    kind: 'http',
    label: 'getGT() (server)',
    path: '/gt/server',
    messages: 1,
  } as const;
  const client = {
    kind: 'http',
    label: 'useGT() (client)',
    path: '/gt/client',
    messages: 1,
  } as const;
  const base = Array.from({ length: 20 }, (_, index) => 10 + (index % 3));
  const markdown = renderMarkdown(
    summarize(
      [
        {
          id: 'gt',
          title: 'GT',
          order: 1,
          files: () => ({}),
          measures: [server, client],
        } as Benchmark,
      ],
      [
        {
          benchmarkId: 'gt',
          measure: server,
          rounds: [{ base, head: base.map((value) => value * 2) }],
        },
        {
          benchmarkId: 'gt',
          measure: client,
          rounds: [],
          error: 'not comparable: head failed to build: boom',
        },
      ]
    ),
    { base: 'base', head: 'head', rounds: 1, threshold: 10, durationMs: 0 }
  );
  expect(markdown).toContain('| ↳ getGT() (server) | **+100.0%** |');
  expect(markdown).toContain('🔴 slower (over 10%)');
  expect(markdown).toContain(
    '| ↳ useGT() (client) | n/a | | ⚠️ not comparable: head failed to build: boom |'
  );
});

it('leaves out benchmarks and sub-rows within noise', () => {
  const markdown = renderMarkdown(
    [
      benchmark('Quiet', noise),
      benchmark('Server', faster),
      benchmark('Mixed', slower, [
        ['steady', noise],
        ['regressed', slower],
      ]),
      benchmark('Hidden regression', noise, [
        ['steady', noise],
        ['sped up', faster],
      ]),
      benchmark('Quiet pair', noise, [
        ['a', noise],
        ['b', noise],
      ]),
      benchmark('Pooled', slower, [
        ['wide one', noise],
        ['wide two', noise],
      ]),
    ],
    context
  );
  const table = markdown.slice(0, markdown.indexOf('<details>'));
  expect(table).toContain(
    [
      '| # | Benchmark | Change | 95% CI | Verdict |',
      '| - | - | -: | -: | - |',
      '| 2 | Server | **−20.0%** | −25.0% … −15.0% | 🟢 faster |',
      '| 3 | Mixed | **+5.0%** | +2.0% … +8.0% | slower |',
      '|  | ↳ regressed | **+5.0%** | +2.0% … +8.0% | slower |',
      '| 4 | Hidden regression | **+1.0%** | −2.0% … +4.0% | within noise |',
      '|  | ↳ sped up | **−20.0%** | −25.0% … −15.0% | 🟢 faster |',
      '| 6 | Pooled | **+5.0%** | +2.0% … +8.0% | slower |',
      '|  | ↳ wide one | **+1.0%** | −2.0% … +4.0% | within noise |',
      '|  | ↳ wide two | **+1.0%** | −2.0% … +4.0% | within noise |',
      '',
      '2 more benchmarks within noise.',
    ].join('\n')
  );
  expect(table).not.toContain('steady');
  expect(markdown).toContain('| Server › Server | node |');
  expect(markdown).toContain('| Mixed › steady | node |');
  expect(markdown).not.toContain('Quiet');
});

it('says so in one line when every benchmark is within noise', () => {
  const markdown = renderMarkdown(
    [benchmark('A', noise), benchmark('B', noise, [['b1', noise]])],
    context
  );
  expect(markdown).toContain(
    'negative is faster.\n\nNo changes beyond noise in 2 benchmarks.\n\n<details><summary>Details</summary>\n\n1 rounds'
  );
  expect(markdown).not.toContain('| # |');
  expect(markdown).not.toContain('| Measure |');
});

it('keeps a failed benchmark', () => {
  const markdown = renderMarkdown(
    [
      benchmark('A', noise),
      {
        id: 'broken',
        title: 'Broken',
        error: 'not comparable: base failed to build',
        measures: [],
      },
    ],
    context
  );
  expect(markdown).toContain(
    '| 2 | Broken | n/a | | ⚠️ not comparable: base failed to build |'
  );
  expect(markdown).toContain('1 more benchmark within noise.');
});
