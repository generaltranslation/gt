import { expect, it } from 'vitest';
import { parseRunnerArgs } from '../runner/args.mjs';

it.each(['billing', '/billing/', '/billing?tab=1', '/billing#top'])(
  'rejects --routes light=%s',
  (path) => {
    expect(() => parseRunnerArgs(['--routes', `light=${path}`])).toThrow(
      '--routes light'
    );
  }
);

it('accepts the home page and nested page paths', () => {
  expect(
    parseRunnerArgs(['--routes', 'light=/,heavyStatic=/a/b']).routes
  ).toEqual({ light: '/', heavyStatic: '/a/b' });
});
