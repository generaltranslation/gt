import { describe, expect, it } from 'vitest';
import {
  addBytes,
  formatPct,
  formatRatio,
  measureBytes,
  median,
  pairedDiffs,
  pctChange,
  percentile,
  ratio,
  renderMarkdownReport,
} from '../stats.mjs';

describe('stats helpers', () => {
  it('computes median and nearest-rank percentile', () => {
    expect(median([10, 2, 6])).toBe(6);
    expect(median([10, 2, 6, 4])).toBe(5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90)).toBe(9);
    expect(percentile([5, 1, 9, 3, 7], 90)).toBe(9);
  });

  it('computes ratios, percentage changes, and paired diffs', () => {
    expect(ratio(3.6, 0.2)).toBe(18);
    expect(ratio(10, 0)).toBeNull();
    expect(pctChange(55.8, 34.3)).toBe(-38.5);
    expect(pairedDiffs([10, 20], [3, 5])).toEqual([7, 15]);
    expect(formatRatio(17.34)).toBe('17.3×');
    expect(formatRatio(4.65)).toBe('4.65×');
    expect(formatPct(-38.5)).toBe('-38.5%');
  });

  it('measures raw, gzip, and brotli bytes', () => {
    const a = measureBytes('hello world '.repeat(50));
    const b = measureBytes('another block '.repeat(50));
    expect(a.raw).toBeGreaterThan(a.gzip);
    expect(a.gzip).toBeGreaterThanOrEqual(a.brotli);
    expect(addBytes(a, b).raw).toBe(a.raw + b.raw);
  });

  it('renders a markdown report table with ratios', () => {
    const md = renderMarkdownReport({
      measuredAt: '2026-12-16T00:00:00.000Z',
      machine: 'test-machine',
      versions: {
        stable: { 'gt-react': '11.4.27' },
        v12: { 'gt-react': '12.0.0-samsara.23' },
      },
      tracks: [
        {
          track: 'usegt-t',
          title: 'useGT t',
          metrics: [
            {
              id: 'm1',
              title: 'Server render',
              unit: 'ms',
              columns: ['stable', 'v12'],
              rows: [
                {
                  label: 'Compiler ON, fr',
                  stable: 3.6,
                  v12: 0.21,
                  p90: { stable: 3.8, v12: 0.22 },
                },
              ],
            },
          ],
          caveats: ['Synthetic test.'],
        },
      ],
    });
    expect(md).toContain(
      '| Compiler ON, fr | 3.6 (p90 3.8) | 0.21 (p90 0.22) | 17.1× | -94.2% |'
    );
    expect(md).toContain('- Synthetic test.');
  });
});
