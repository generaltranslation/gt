import { expect, it } from 'vitest';
import { markdownReport, reportRows } from '../runner/report.mjs';

function bySide(value) {
  return { base: value, head: value };
}

it('reports a scenario with unexpected statuses as failed, not as timings', () => {
  const timing = { p50: 2, p95: 3, mean: 2.1 };
  const results = {
    meta: { env: {} },
    sources: bySide({ sha: 'a'.repeat(40) }),
    manifests: bySide({ counts: {}, locales: [] }),
    correctness: bySide({ checks: [] }),
    build: bySide({ phases: {} }),
    clientJs: bySide({ total: {}, routes: {} }),
    html: bySide({}),
    latency: [
      {
        name: 'light fr',
        expectStatus: 200,
        base: timing,
        head: { ...timing, statuses: { 500: 10 }, unexpectedCount: 10 },
      },
    ],
    memory: bySide({}),
  };
  const rows = reportRows(results).filter((row) =>
    row.metric?.startsWith('light fr')
  );
  expect(rows.map((row) => [row.base, row.head])).toEqual([
    [2, undefined],
    [3, undefined],
    [2.1, undefined],
  ]);
  expect(markdownReport(results)).toContain(
    'Correctness: base passed, head FAILED (light fr: 10 of 10 responses had status 500, expected 200).'
  );
});
