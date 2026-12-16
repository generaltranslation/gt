import { expect, test, vi } from 'vitest';
import { isBundleReportTarget } from '../bundle-report-target.mjs';

const repository = 'org/repo';
const parent = (ref, full_name = repository) => ({
  head: { repo: { full_name } },
  base: { ref },
});

test.each([
  ['direct', 'samsara', {}, true],
  [
    'stack',
    'feat/b',
    { 'feat/b': [parent('feat/a')], 'feat/a': [parent('samsara')] },
    true,
  ],
  ['unrelated branch', 'feature', {}, false],
  ['main with an open sync PR', 'main', { main: [parent('samsara')] }, false],
  [
    'fork parent',
    'feature',
    { feature: [parent('samsara', 'org/fork')] },
    false,
  ],
  [
    'ambiguous parent',
    'feature',
    { feature: [parent('main'), parent('samsara')] },
    false,
  ],
  ['cycle', 'a', { a: [parent('b')], b: [parent('a')] }, false],
])('%s', async (_, base, parents, expected) => {
  const fetchImpl = vi.fn(async (url) => {
    const query = new URL(url).searchParams;
    const head = query.get('head');
    if (query.get('state') !== 'open' || !head?.startsWith('org:'))
      return new Response(null, { status: 400 });
    return Response.json(parents[head.slice('org:'.length)] ?? []);
  });
  await expect(
    isBundleReportTarget({ base, repository, token: 'test', fetchImpl })
  ).resolves.toBe(expected);
  if (base === 'samsara' || base === 'main')
    expect(fetchImpl).not.toHaveBeenCalled();
});

test('bounds lookups even when every parent has a different name', async () => {
  const fetchImpl = vi.fn(async (url) => {
    const index = Number(new URL(url).searchParams.get('head').split(':')[1]);
    return Response.json([parent(index >= 10 ? 'samsara' : String(index + 1))]);
  });
  await expect(
    isBundleReportTarget({ base: '0', repository, token: 'test', fetchImpl })
  ).resolves.toBe(false);
  expect(fetchImpl).toHaveBeenCalledTimes(10);
});
