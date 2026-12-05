import { expect, it } from 'vitest';
import { resolveProfile } from '../profiles.mjs';

it.each([
  ['catalogSize', '0'],
  ['components', '2.5'],
  ['dynamicRouteRatio', '1.5'],
  ['dynamicRouteRatio', '0'],
  ['routes', ''],
  ['entriesPerComponent', '6,3'],
  ['entriesPerPage', '4'],
])('rejects --set %s=%s', (key, value) => {
  expect(() => resolveProfile('small', { [key]: value })).toThrow(key);
});

it('accepts valid count and range overrides', () => {
  expect(
    resolveProfile('small', { catalogSize: '5', entriesPerComponent: '4,8' })
  ).toMatchObject({ catalogSize: 5, entriesPerComponent: [4, 8] });
});
