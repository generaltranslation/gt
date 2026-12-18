import { expect, it } from 'vitest';
import { parseCount, selectBenchmarkIds } from '../options.ts';

it.each(['0', '-2', '1.5', 'five'])('rejects %j as a count', (value) => {
  expect(() => parseCount('--rounds', value)).toThrow(
    `--rounds must be a positive integer, not ${value}`
  );
});

it('rejects an unknown benchmark id and lists the known ones', () => {
  expect(() => selectBenchmarkIds(['gt', 'middleware'], ['midleware'])).toThrow(
    'Unknown benchmark midleware; known: gt, middleware'
  );
});
