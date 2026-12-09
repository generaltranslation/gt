import { expect, it } from 'vitest';
import { renderMarkdown, summarize, verdict } from '../report.ts';
import type { Benchmark, MeasureResult } from '../types.ts';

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

function nodeResult(benchmarkId: string, label: string, factor: number) {
  const base = Array.from({ length: 20 }, (_, index) => 100 + (index % 5));
  return {
    benchmarkId,
    measure: {
      kind: 'node',
      label,
      entry: `node/${label}/bench.ts`,
      operations: 1,
      operation: 'call',
    },
    rounds: Array.from({ length: 3 }, () => ({
      base,
      head: base.map((value) => value * factor),
    })),
  } satisfies MeasureResult;
}

function benchmark(id: string, labels: string[]): Benchmark {
  return {
    id,
    title: id,
    order: 1,
    files: () => ({}),
    measures: labels.map((label) => ({
      kind: 'node',
      label,
      entry: `node/${label}/bench.ts`,
      operations: 1,
      operation: 'call',
    })),
  } as Benchmark;
}

const context = {
  base: 'base',
  head: 'head',
  rounds: 3,
  threshold: 10,
  durationMs: 0,
};

it('lists only benchmarks and sub-rows that changed beyond noise', () => {
  const markdown = renderMarkdown(
    summarize(
      [
        benchmark('steady', ['steady']),
        benchmark('faster', ['faster']),
        benchmark('mixed', ['same', 'slower']),
      ],
      [
        nodeResult('steady', 'steady', 1),
        nodeResult('faster', 'faster', 0.5),
        nodeResult('mixed', 'same', 1),
        nodeResult('mixed', 'slower', 1.5),
      ]
    ),
    context
  );
  const table = markdown.slice(0, markdown.indexOf('<details>'));
  expect(table).not.toContain('steady');
  expect(table).toContain('| 2 | faster | **−50.0%** |');
  expect(table).toMatch(/\| 3 \| mixed \| .* \| 🔴 slower \(over 10%\) \|/);
  expect(table).toContain('| ↳ slower | **+50.0%** |');
  expect(table).not.toContain('↳ same');
  expect(table).toContain('1 of 3 benchmarks within noise are not shown.');
  expect(markdown).toContain('| steady › steady | node |');
});

it('collapses the table when every benchmark is within noise', () => {
  const markdown = renderMarkdown(
    summarize(
      [benchmark('steady', ['steady'])],
      [nodeResult('steady', 'steady', 1.01)]
    ),
    context
  );
  expect(markdown).toContain('No benchmark changed beyond noise.');
  expect(markdown).not.toContain('| # | Benchmark |');
  expect(markdown).not.toContain('are not shown');
});
