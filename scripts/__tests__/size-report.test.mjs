import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  compareSizes,
  formatBytes,
  parseSizeLimitOutput,
  renderSizeReport,
  run,
  SIZE_REPORT_HEADING,
} from '../size-report.mjs';

const entry = (name, size, passed = true) => ({ name, size, passed });

describe('renderSizeReport', () => {
  it('lists only entries whose size changed and counts the rest', () => {
    const report = renderSizeReport(
      compareSizes(
        [
          entry('gt-react', 35130),
          entry('gt-next', 59380),
          entry('gt-node', 26700),
        ],
        [
          entry('gt-react', 35210),
          entry('gt-next', 59310),
          entry('gt-node', 26700),
        ]
      )
    );
    expect(report).toBe(
      [
        SIZE_REPORT_HEADING,
        '',
        '| Path | Size | Change |',
        '| - | -: | -: |',
        '| gt-react | 35.21 kB | +80 B (+0.23%) 🔺 |',
        '| gt-next | 59.31 kB | −70 B (−0.12%) 🔽 |',
        '',
        '1 unchanged entry omitted.',
        '',
      ].join('\n')
    );
  });

  it('says so in one line when nothing changed', () => {
    const sizes = [entry('a', 100), entry('b', 2000)];
    expect(renderSizeReport(compareSizes(sizes, sizes))).toBe(
      `${SIZE_REPORT_HEADING}\n\nNo bundle size changes across 2 entries.\n`
    );
  });

  it('shows added and removed entries', () => {
    const report = renderSizeReport(
      compareSizes(
        [entry('old', 500), entry('same', 10)],
        [entry('new', 1500), entry('same', 10)]
      )
    );
    expect(report).toContain('| new | 1.5 kB | new |');
    expect(report).toContain('| old | — | removed |');
    expect(report).not.toContain('| same |');
  });

  it('keeps an unchanged entry that is over its limit', () => {
    const report = renderSizeReport(
      compareSizes([entry('big', 4000)], [entry('big', 4000, false)])
    );
    expect(report).toContain('| big | 4 kB | ');
    expect(report).toContain('⛔ over limit');
  });

  it('escapes pipes in entry names', () => {
    const report = renderSizeReport(
      compareSizes([entry('a | b', 1)], [entry('a | b', 2)])
    );
    expect(report).toContain('| a \\| b | 2 B | +1 B (+100.00%) 🔺 |');
  });
});

describe('formatBytes', () => {
  it.each([
    [0, '0 B'],
    [999, '999 B'],
    [1000, '1 kB'],
    [21410, '21.41 kB'],
    [70346, '70.35 kB'],
  ])('formats %i as %s', (bytes, expected) => {
    expect(formatBytes(bytes)).toBe(expected);
  });
});

describe('parseSizeLimitOutput', () => {
  it.each([
    ['', 'The head size-limit output is not JSON.'],
    ['{"name":"a"}', 'The head size-limit output is not a list of entries.'],
  ])('rejects %j', (text, message) => {
    expect(() => parseSizeLimitOutput(text, 'head')).toThrow(message);
  });
});

describe('run', () => {
  async function files(base, head) {
    const dir = await mkdtemp(path.join(tmpdir(), 'size-report-'));
    const paths = ['base.json', 'head.json', 'report.md'].map((name) =>
      path.join(dir, name)
    );
    await writeFile(paths[0], base);
    await writeFile(paths[1], head);
    return paths;
  }

  it('writes the report and reports whether every entry passed', async () => {
    const paths = await files(
      JSON.stringify([entry('a', 100)]),
      JSON.stringify([entry('a', 120, false)])
    );
    expect(await run(paths)).toBe(false);
    expect(await readFile(paths[2], 'utf8')).toContain(
      '| a | 120 B | +20 B (+20.00%) 🔺 ⛔ over limit |'
    );
  });

  it('fails without writing a report when the base output is not JSON', async () => {
    const paths = await files(
      'Error: build failed',
      JSON.stringify([entry('a', 100)])
    );
    await expect(run(paths)).rejects.toThrow(
      'The base size-limit output is not JSON.'
    );
    await expect(readFile(paths[2], 'utf8')).rejects.toThrow();
  });
});
