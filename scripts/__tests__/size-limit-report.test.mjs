import { describe, expect, it } from 'vitest';
import {
  commentMarker,
  compareSizes,
  formatBytes,
  parseSizeLimitOutput,
  renderSizeReport,
} from '../size-limit-report.mjs';

function sizes(entries) {
  return parseSizeLimitOutput(
    JSON.stringify(
      entries.map(([name, size, passed = true]) => ({ name, size, passed }))
    )
  );
}

describe('renderSizeReport', () => {
  it('lists only the entries whose size changed', () => {
    const markdown = renderSizeReport(
      compareSizes(
        sizes([
          ['gt-i18n', 26470],
          ['gt-react', 36000],
          ['gt-next', 60800],
        ]),
        sizes([
          ['gt-i18n', 26368],
          ['gt-react', 36000],
          ['gt-next', 60900],
        ])
      ),
      { base: 'abc1234' }
    );
    expect(markdown.startsWith(commentMarker)).toBe(true);
    expect(markdown).toContain('2 of 3 entries changed');
    expect(markdown).toContain(
      '| gt-i18n | 25.85 KB | 25.75 KB | −102 B (−0.39%) 🔽 |'
    );
    expect(markdown).toContain(
      '| gt-next | 59.38 KB | 59.47 KB | +100 B (+0.16%) 🔺 |'
    );
    expect(markdown).not.toContain('gt-react');
  });

  it('reports a single byte of change', () => {
    const markdown = renderSizeReport(
      compareSizes(sizes([['core', 100000]]), sizes([['core', 100001]])),
      { base: 'abc1234' }
    );
    expect(markdown).toContain(
      '| core | 97.66 KB | 97.66 KB | +1 B (+0.00%) 🔺 |'
    );
  });

  it('collapses to one line when nothing changed', () => {
    const markdown = renderSizeReport(
      compareSizes(
        sizes([
          ['a', 1],
          ['b', 2],
        ]),
        sizes([
          ['a', 1],
          ['b', 2],
        ])
      ),
      { base: 'abc1234' }
    );
    expect(markdown).toBe(
      `${commentMarker}\n### Bundle size\n\nNo bundle size changes across 2 entries against base \`abc1234\`.\n`
    );
  });

  it('keeps an unchanged entry that exceeds its limit', () => {
    const markdown = renderSizeReport(
      compareSizes(sizes([['big', 4096]]), sizes([['big', 4096, false]])),
      { base: 'abc1234' }
    );
    expect(markdown).toContain('| big | 4 KB | 4 KB | 0 B ❌ over limit |');
  });

  it('reports added and removed entries', () => {
    const markdown = renderSizeReport(
      compareSizes(sizes([['old', 500]]), sizes([['new', 2048]])),
      { base: 'abc1234' }
    );
    expect(markdown).toContain('| new | – | 2 KB | new |');
    expect(markdown).toContain('| old | 500 B | – | removed |');
  });
});

it('formats sizes like the size-limit action did', () => {
  expect(formatBytes(400)).toBe('400 B');
  expect(formatBytes(1024)).toBe('1 KB');
  expect(formatBytes(21923)).toBe('21.41 KB');
});

it('rejects output that is not a size-limit result list', () => {
  expect(() => parseSizeLimitOutput('{}')).toThrow(/not an array/);
  expect(() => parseSizeLimitOutput('')).toThrow();
});
