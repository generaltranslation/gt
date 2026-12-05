import type { RoundSamples } from './types.ts';

export type Estimate = {
  /** head / base; 1.05 is 5% slower. */
  ratio: number;
  low: number;
  high: number;
};

const bootstrapIterations = 2000;

function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function median(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * The mean of the middle 80% of samples. Request times are often bimodal
 * (some requests pay for a garbage collection), which makes a median jump
 * between modes; a trimmed mean moves smoothly and still counts a change in
 * how often the slow mode occurs.
 */
export function trimmedMean(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const trim = Math.floor(sorted.length * 0.1);
  const kept = sorted.slice(trim, sorted.length - trim);
  return kept.reduce((sum, value) => sum + value, 0) / kept.length;
}

function pooledRatio(rounds: RoundSamples[]): number {
  return (
    trimmedMean(rounds.flatMap((round) => round.head)) /
    trimmedMean(rounds.flatMap((round) => round.base))
  );
}

function resample(
  round: RoundSamples,
  paired: boolean,
  random: () => number
): RoundSamples {
  const draw = (length: number) =>
    Array.from({ length }, () => Math.floor(random() * length));
  if (paired) {
    const picked = draw(round.base.length);
    return {
      base: picked.map((index) => round.base[index]),
      head: picked.map((index) => round.head[index]),
    };
  }
  return {
    base: draw(round.base.length).map((index) => round.base[index]),
    head: draw(round.head.length).map((index) => round.head[index]),
  };
}

function quantile(sorted: number[], fraction: number): number {
  return sorted[
    Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))
  ];
}

function geometricMean(values: number[]): number {
  return Math.exp(
    values.reduce((sum, value) => sum + Math.log(value), 0) / values.length
  );
}

/**
 * Estimates head/base as the ratio of pooled trimmed means for each measure, and
 * their geometric mean for the benchmark, with a 95% interval from a
 * two-level bootstrap: rounds, then samples within each round. Every measure
 * shares the rounds drawn in an iteration; a paired measure draws its base and
 * head samples at the same indices.
 */
export function estimate(
  measures: { rounds: RoundSamples[]; paired: boolean }[]
): {
  headline: Estimate;
  measures: Estimate[];
} {
  const random = createRandom(0x9e3779b9);
  const roundCount = Math.min(...measures.map(({ rounds }) => rounds.length));
  const draws: number[][] = measures.map(() => []);
  const headlineDraws: number[] = [];
  for (let iteration = 0; iteration < bootstrapIterations; iteration++) {
    const picked = Array.from({ length: roundCount }, () =>
      Math.floor(random() * roundCount)
    );
    const ratios = measures.map(({ rounds, paired }, index) => {
      const ratio = pooledRatio(
        picked.map((roundIndex) => resample(rounds[roundIndex], paired, random))
      );
      draws[index].push(ratio);
      return ratio;
    });
    headlineDraws.push(geometricMean(ratios));
  }
  const summarize = (ratio: number, values: number[]): Estimate => {
    const sorted = [...values].sort((left, right) => left - right);
    return {
      ratio,
      low: quantile(sorted, 0.025),
      high: quantile(sorted, 0.975),
    };
  };
  const ratios = measures.map(({ rounds }) => pooledRatio(rounds));
  return {
    headline: summarize(geometricMean(ratios), headlineDraws),
    measures: ratios.map((ratio, index) => summarize(ratio, draws[index])),
  };
}
