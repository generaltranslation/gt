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
