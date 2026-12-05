import { expect, it } from 'vitest';
import { renderMarkdown, verdict } from '../report.ts';
import type { MeasureResult } from '../types.ts';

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
