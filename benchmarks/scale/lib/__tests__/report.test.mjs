import { expect, it } from 'vitest';
import { markdownReport, reportRows } from '../runner/report.mjs';

function bySide(value) {
  return { base: value, head: value };
}

function results({
  sources = bySide({ sha: 'a'.repeat(40) }),
  latency = [],
  html = bySide({}),
}) {
  return {
    meta: { env: {} },
    sources,
    manifests: bySide({ counts: {}, locales: [] }),
    correctness: bySide({ checks: [] }),
    build: bySide({ phases: {} }),
    clientJs: bySide({ total: {}, routes: {} }),
    html,
    latency,
    memory: bySide({}),
  };
}

it('reports a scenario with unexpected statuses as failed, not as timings', () => {
  const timing = { p50: 2 };
  const failed = results({
    latency: [
      {
        name: 'light fr',
        expectStatus: 200,
        base: timing,
        head: { ...timing, statuses: { 500: 10 }, unexpectedCount: 10 },
      },
    ],
  });
  const row = reportRows(failed).find(
    (candidate) => candidate.metric === 'light fr p50'
  );
  expect([row.base, row.head]).toEqual([2, undefined]);
  expect(markdownReport(failed)).toContain(
    'Correctness: base passed, head FAILED (light fr: 10 of 10 responses had status 500, expected 200).'
  );
});

it('notes an SWC plugin that was not built instead of comparing hashes', () => {
  const sources = {
    base: { sha: 'a'.repeat(40), swcPlugin: { sourceTree: 'tree-a' } },
    head: { sha: 'b'.repeat(40), swcPlugin: { sourceTree: 'tree-b' } },
  };
  expect(markdownReport(results({ sources }))).toContain(
    'The SWC plugin was not built for base and head, so its builds were not compared.'
  );
});

it('reports a document with an error status as failed, not as its size', () => {
  const page = { path: '/fr/a', status: 200, raw: 4096 };
  const failed = results({
    html: {
      base: { 'heavyStatic fr': page },
      head: { 'heavyStatic fr': { ...page, status: 500 } },
    },
  });
  const row = reportRows(failed).find(
    (candidate) => candidate.metric === 'HTML heavyStatic fr (raw)'
  );
  expect([row.base, row.head]).toEqual([4096, undefined]);
  expect(markdownReport(failed)).toContain(
    'head FAILED (heavyStatic fr document /fr/a: status 500)'
  );
});
