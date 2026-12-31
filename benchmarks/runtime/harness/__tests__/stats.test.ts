import { expect, it } from 'vitest';
import { estimate } from '../stats.ts';
import type { RoundSamples } from '../types.ts';

it('keeps a paired slowdown outside the interval when base requests alternate between fast and slow', () => {
  const base = Array.from({ length: 30 }, (_, index) => (index % 2 ? 30 : 5));
  const round: RoundSamples = {
    base,
    head: base.map((value) => value * 1.12),
  };
  const {
    measures: [change],
  } = estimate([{ rounds: [round], paired: true }]);
  expect(change.low).toBeGreaterThan(1.1);
});
