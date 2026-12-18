import { valuesFor, type Runtime } from './values.ts';

export const WINDOW_MS = 100;

export function warmThroughput(
  render: ReturnType<Runtime['make']>,
  keys: string[],
  count: number,
  expectedChars: number
): number {
  // Read the clock at most once per 1,000 messages, even for small catalogs.
  const passes = Math.max(1, Math.ceil(1000 / count));
  function measure() {
    let chars = 0;
    let batches = 0;
    let elapsed = 0;
    const start = performance.now();
    do {
      for (let pass = 0; pass < passes; pass++)
        for (let i = 0; i < count; i++)
          chars += render(keys[i]!, valuesFor(i), i).length;
      batches++;
      elapsed = performance.now() - start;
    } while (elapsed < WINDOW_MS);
    if (chars !== expectedChars * passes * batches)
      throw new Error('Warm rendering changed the output length');
    return (count * passes * batches) / elapsed;
  }
  measure();
  return measure();
}
