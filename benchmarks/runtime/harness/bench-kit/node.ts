import { performance } from 'node:perf_hooks';

export const resultPrefix = 'BENCH_RESULT ';

let sink: unknown;

function readNumber(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

async function runBatch(
  operation: () => unknown,
  iterations: number
): Promise<number> {
  const start = performance.now();
  for (let index = 0; index < iterations; index++) {
    const result = operation();
    sink = result instanceof Promise ? await result : result;
  }
  return performance.now() - start;
}

/**
 * Times `operation` in batches sized to `BENCH_SAMPLE_MS` after a
 * `BENCH_WARMUP_MS` warmup, and prints each batch's microseconds per
 * call of `operation` for the runner.
 */
export async function runNodeBench(operation: () => unknown): Promise<void> {
  const samples = readNumber('BENCH_SAMPLES', 25);
  const sampleMs = readNumber('BENCH_SAMPLE_MS', 25);
  const warmupMs = readNumber('BENCH_WARMUP_MS', 1000);

  let iterations = 1;
  let elapsed = await runBatch(operation, iterations);
  while (elapsed < sampleMs / 4) {
    iterations *= 2;
    elapsed = await runBatch(operation, iterations);
  }
  iterations = Math.max(1, Math.round((iterations * sampleMs) / elapsed));

  const warmupEnd = performance.now() + warmupMs;
  while (performance.now() < warmupEnd) {
    await runBatch(operation, iterations);
  }

  const results: number[] = [];
  for (let index = 0; index < samples; index++) {
    results.push(((await runBatch(operation, iterations)) / iterations) * 1000);
  }
  if (sink === Symbol.for('never')) process.stdout.write('');
  process.stdout.write(`${resultPrefix}${JSON.stringify(results)}\n`);
}
