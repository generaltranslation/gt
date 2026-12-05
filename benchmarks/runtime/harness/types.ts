/** A page of the benchmark app, requested over HTTP from `next start` in the benchmark locale. */
export type HttpMeasure = {
  kind: 'http';
  label: string;
  path: string;
  /** Translated messages the page renders, each showing the marker once in its rendered text. */
  messages: number;
};

/**
 * A Node program, bundled through the ref's GT compiler, that calls
 * `runNodeBench()` from `bench-kit/node` once.
 */
export type NodeMeasure = {
  kind: 'node';
  label: string;
  /** App-relative path of the entry file, one of the benchmark's `files`. */
  entry: string;
  /** How many of `operation` one call of the timed function performs, so the report shows the cost of one. */
  operations: number;
  operation: string;
  env?: Record<string, string>;
};

export type Measure = HttpMeasure | NodeMeasure;

/** Exported as `benchmark` from `scenarios/<id>.ts`. */
export type Benchmark = {
  id: string;
  title: string;
  /** Position in the report. */
  order: number;
  /** App-relative path to file contents, written into each ref's benchmark app. */
  files: () => Record<string, string>;
  /** The headline is the geometric mean of these measures' ratios. */
  measures: [Measure, ...Measure[]];
};

export type RefName = 'base' | 'head';

/** Wall-clock milliseconds per sample, one array per round. */
export type RoundSamples = Record<RefName, number[]>;

export type MeasureResult = {
  benchmarkId: string;
  measure: Measure;
  rounds: RoundSamples[];
  error?: string;
};
