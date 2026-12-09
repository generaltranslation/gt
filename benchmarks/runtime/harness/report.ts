import { estimate, trimmedMean, type Estimate } from './stats.ts';
import type { Benchmark, MeasureResult, RoundSamples } from './types.ts';

export const commentMarker = '<!-- gt-runtime-benchmarks -->';

/** Changes smaller than this are reported as noise even when the interval excludes zero. */
const noiseFloor = 0.03;

export type ReportContext = {
  base: string;
  head: string;
  rounds: number;
  threshold: number;
  durationMs: number;
};

export type BenchmarkSummary = {
  id: string;
  title: string;
  headline?: Estimate;
  measures: { label: string; estimate?: Estimate; result: MeasureResult }[];
  error?: string;
};

export function summarize(
  benchmarks: Benchmark[],
  results: MeasureResult[]
): BenchmarkSummary[] {
  return benchmarks.map((benchmark) => {
    const own = results.filter((result) => result.benchmarkId === benchmark.id);
    const error = own.find((result) => result.error)?.error;
    if (error) {
      const measured = own.filter((result) => !result.error);
      const estimates =
        measured.length > 0
          ? estimate(
              measured.map((result) => ({
                rounds: result.rounds,
                paired: result.measure.kind === 'http',
              }))
            ).measures
          : [];
      return {
        id: benchmark.id,
        title: benchmark.title,
        error,
        measures: own.map((result) => ({
          label: result.measure.label,
          estimate: estimates[measured.indexOf(result)],
          result,
        })),
      };
    }
    const estimates = estimate(
      own.map((result) => ({
        rounds: result.rounds,
        paired: result.measure.kind === 'http',
      }))
    );
    return {
      id: benchmark.id,
      title: benchmark.title,
      headline: estimates.headline,
      measures: own.map((result, index) => ({
        label: result.measure.label,
        estimate: estimates.measures[index],
        result,
      })),
    };
  });
}

function percent(ratio: number): string {
  const value = (ratio - 1) * 100;
  const sign = value > 0 ? '+' : value < 0 ? '−' : '±';
  return `${sign}${Math.abs(value).toFixed(1)}%`;
}

export function verdict(value: Estimate, threshold: number): string {
  if (Math.abs(value.ratio - 1) < noiseFloor) return 'within noise';
  if (value.low > 1 && value.ratio - 1 > threshold / 100) {
    return `🔴 slower (over ${threshold}%)`;
  }
  if (value.low > 1) return 'slower';
  if (value.high < 1) return '🟢 faster';
  return 'within noise';
}

function isNotable(value: Estimate | undefined, threshold: number): boolean {
  return !value || verdict(value, threshold) !== 'within noise';
}

function row(
  index: string,
  title: string,
  value: Estimate | undefined,
  threshold: number,
  error?: string
): string {
  if (!value)
    return `| ${index} | ${title} | n/a | | ⚠️ ${error ?? 'failed'} |`;
  return `| ${index} | ${title} | **${percent(value.ratio)}** | ${percent(value.low)} … ${percent(value.high)} | ${verdict(value, threshold)} |`;
}

function pooledMean(rounds: RoundSamples[], ref: 'base' | 'head'): number {
  return trimmedMean(rounds.flatMap((round) => round[ref]));
}

export function renderMarkdown(
  summaries: BenchmarkSummary[],
  context: ReportContext
): string {
  const lines = [
    commentMarker,
    '### Runtime benchmarks',
    '',
    `Head \`${context.head}\` against base \`${context.base}\` (merge base). Change in time per render or call; negative is faster. Only changes beyond noise are listed.`,
    '',
    '| # | Benchmark | Change | 95% CI | Verdict |',
    '| - | - | -: | -: | - |',
  ];
  let omitted = 0;
  summaries.forEach((summary, index) => {
    const changed =
      summary.measures.length > 1
        ? summary.measures.filter((measure) =>
            isNotable(measure.estimate, context.threshold)
          )
        : [];
    if (!isNotable(summary.headline, context.threshold) && !changed.length) {
      omitted++;
      return;
    }
    lines.push(
      row(
        String(index + 1),
        summary.title,
        summary.headline,
        context.threshold,
        summary.error
      )
    );
    for (const measure of changed) {
      lines.push(
        row(
          '',
          `↳ ${measure.label}`,
          measure.estimate,
          context.threshold,
          measure.result.error
        )
      );
    }
  });
  if (omitted === summaries.length) {
    lines.splice(-2, 2, 'No benchmark changed beyond noise.');
  } else if (omitted > 0) {
    lines.push(
      '',
      `${omitted} of ${summaries.length} benchmarks within noise are not shown.`
    );
  }
  lines.push(
    '',
    '<details><summary>Details</summary>',
    '',
    '| Measure | Kind | Base | Head |',
    '| - | - | -: | -: |'
  );
  for (const summary of summaries) {
    for (const { label, result } of summary.measures) {
      if (result.error) continue;
      const { measure } = result;
      const cost = (ref: 'base' | 'head') =>
        measure.kind === 'http'
          ? `${pooledMean(result.rounds, ref).toFixed(3)} ms/request`
          : `${(pooledMean(result.rounds, ref) / measure.operations).toFixed(3)} µs/${measure.operation}`;
      lines.push(
        `| ${summary.title} › ${label} | ${measure.kind} | ${cost('base')} | ${cost('head')} |`
      );
    }
  }
  lines.push(
    '',
    `${context.rounds} rounds, each with fresh server and node processes, base and head interleaved. Change is the ratio of pooled 10% trimmed means (shown above); the interval is a two-level bootstrap over rounds and samples. A headline with sub-rows is their geometric mean. Changes under ${noiseFloor * 100}% count as noise; rows are flagged when the change is over ${context.threshold}% and the interval excludes zero. Took ${(context.durationMs / 60000).toFixed(1)} min.`,
    '',
    'Reproduce locally: `pnpm bench:runtime --base <base ref>` (see `benchmarks/runtime/README.md`).',
    '',
    '</details>',
    ''
  );
  return lines.join('\n');
}
