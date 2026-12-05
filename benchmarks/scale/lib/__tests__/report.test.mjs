import { expect, it } from 'vitest';
import { markdownReport, reportRows } from '../runner/report.mjs';

function bySide(value) {
  return { base: value, head: value };
}

it('reports a scenario with unexpected statuses as failed, not as timings', () => {
  const timing = { p50: 2 };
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
  const row = reportRows(results).find(
    (candidate) => candidate.metric === 'light fr p50'
  );
  expect([row.base, row.head]).toEqual([2, undefined]);
  expect(markdownReport(results)).toContain(
    'Correctness: base passed, head FAILED (light fr: 10 of 10 responses had status 500, expected 200).'
  );
});
