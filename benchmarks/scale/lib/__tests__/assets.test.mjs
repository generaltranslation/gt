import { expect, it } from 'vitest';
import { scriptSources } from '../runner/assets.mjs';

it('leaves noModule scripts out of first-load JS', () => {
  const html =
    '<script src="/_next/static/chunks/app.js"></script>' +
    '<script src="/_next/static/chunks/polyfills.js" noModule=""></script>';
  expect(scriptSources(html)).toEqual(['/_next/static/chunks/app.js']);
});
