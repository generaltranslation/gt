import { describe, expect, it } from 'vitest';
import { parseCliSizes, parsePositiveInt, parseRunnerArgs } from '../args.mjs';
import { parseTimeOutput } from '../tracks/cli.mjs';

describe('parseTimeOutput', () => {
  it('parses macOS /usr/bin/time -l output', () => {
    const sample = `
        1.14 real         4.50 user         0.20 sys
          1160773632  maximum resident set size
          1124073472  peak memory footprint
`;
    const parsed = parseTimeOutput(sample, 'darwin');
    expect(parsed.wallS).toBeCloseTo(1.14, 5);
    expect(parsed.cpuS).toBeCloseTo(4.7, 5);
    expect(parsed.rssMB).toBeCloseTo(1107, 0);
    expect(parsed.footprintMB).toBeCloseTo(1072, 0);
  });

  it('parses GNU time -v m:ss.ff wall clock on Linux', () => {
    const sample = `
\tUser time (seconds): 1.25
\tSystem time (seconds): 0.15
\tElapsed (wall clock) time (h:mm:ss or m:ss): 0:00.03
\tMaximum resident set size (kbytes): 458752
`;
    const parsed = parseTimeOutput(sample, 'linux');
    expect(parsed.wallS).toBeCloseTo(0.03, 5);
    expect(parsed.cpuS).toBeCloseTo(1.4, 5);
    expect(parsed.rssMB).toBeCloseTo(448, 0);
    expect(Number.isNaN(parsed.footprintMB)).toBe(true);
  });

  it('parses GNU time -v h:mm:ss wall clock on Linux', () => {
    const sample = `
\tUser time (seconds): 10.00
\tSystem time (seconds): 2.00
\tElapsed (wall clock) time (h:mm:ss or m:ss): 1:02:03.45
\tMaximum resident set size (kbytes): 102400
`;
    const parsed = parseTimeOutput(sample, 'linux');
    expect(parsed.wallS).toBeCloseTo(3723.45, 5);
    expect(parsed.cpuS).toBeCloseTo(12, 5);
    expect(parsed.rssMB).toBeCloseTo(100, 0);
  });
});

describe('runner CLI argument validation', () => {
  const tracks = [
    'usegt-t',
    't-component',
    'ssr-mixed',
    'client-spa',
    'bundles',
    'cli',
  ];

  it('rejects zero, negative, fractional, and non-numeric counts', () => {
    expect(() => parsePositiveInt('0', 'cli-rounds')).toThrow(
      /positive whole number/
    );
    expect(() => parsePositiveInt('-2', 'rounds')).toThrow(
      /positive whole number/
    );
    expect(() => parsePositiveInt('1.5', 'rounds')).toThrow(
      /positive whole number/
    );
    expect(() => parsePositiveInt('abc', 'rounds')).toThrow(
      /positive whole number/
    );
  });

  it('rejects cli sizes that yield no editable <h2> panel', () => {
    expect(() => parseCliSizes('1')).toThrow(/no editable <h2> panel/);
    expect(() => parseCliSizes('0')).toThrow(/positive whole number/);
    expect(parseCliSizes('120')).toEqual([120]);
  });

  it('parses independent stable compiler/CLI pins and validates rounds', () => {
    const parsed = parseRunnerArgs(
      [
        '--only',
        'cli',
        '--stable',
        '11.4.27',
        '--stable-compiler',
        '1.3.72',
        '--stable-cli',
        '2.29.1',
        '--cli-rounds',
        '2',
        '--cli-sizes',
        '120',
      ],
      tracks
    );
    expect(parsed.stableVersion).toBe('11.4.27');
    expect(parsed.stableCompilerVersion).toBe('1.3.72');
    expect(parsed.stableCliVersion).toBe('2.29.1');
    expect(parsed.cliRounds).toBe(2);
    expect(parsed.cliSizes).toEqual([120]);
    expect(() =>
      parseRunnerArgs(['--only', 'cli', '--cli-rounds', '0'], tracks)
    ).toThrow(/cli-rounds/);
    expect(() =>
      parseRunnerArgs(['--only', 'cli', '--cli-sizes', '1'], tracks)
    ).toThrow(/no editable <h2> panel/);
  });
});
