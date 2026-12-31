import { expect, it } from 'vitest';
import { forEachLimit } from '../for-each-limit.mjs';

function fakeWriter(failAt) {
  const state = { active: 0, peak: 0, started: [], written: [] };
  const write = async (item) => {
    state.started.push(item);
    state.active += 1;
    state.peak = Math.max(state.peak, state.active);
    await new Promise((resolve) => setImmediate(resolve));
    state.active -= 1;
    if (item === failAt) throw new Error(`write ${item} failed`);
    state.written.push(item);
  };
  return { state, write };
}

it.each([
  { items: 10, limit: 3, failAt: undefined, peak: 3, written: 10, started: 10 },
  { items: 10, limit: 3, failAt: 4, peak: 3, written: 6, started: 7 },
])(
  'writes $items items $limit at a time (failing at $failAt)',
  async ({ items, limit, failAt, peak, written, started }) => {
    const { state, write } = fakeWriter(failAt);
    const run = forEachLimit(
      Array.from({ length: items }, (_, item) => item),
      limit,
      write
    );
    if (failAt === undefined) await run;
    else await expect(run).rejects.toThrow(`write ${failAt} failed`);
    await new Promise((resolve) => setImmediate(resolve));
    expect([state.peak, state.written.length, state.started.length]).toEqual([
      peak,
      written,
      started,
    ]);
  }
);
