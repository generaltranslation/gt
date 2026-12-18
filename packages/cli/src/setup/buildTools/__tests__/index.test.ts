import { describe, expect, it } from 'vitest';
import { getSetupDocsUrl } from '../index.js';

const docs = 'https://generaltranslation.com/docs/react';

describe('setup docs URLs', () => {
  it.each([
    ['next-app', `${docs}/nextjs-quickstart`],
    ['next-pages', `${docs}/nextjs-pages-router-quickstart`],
    ['vite', `${docs}/react-spa-quickstart`],
    ['tanstack-start', `${docs}/tanstack-start/setup`],
    ['react-router', `${docs}/react-router-quickstart`],
    ['react', `${docs}/react-quickstart`],
    ['gatsby', `${docs}/react-quickstart`],
    [undefined, `${docs}/react-quickstart`],
  ])('links %s to %s', (framework, url) => {
    expect(getSetupDocsUrl(framework)).toBe(url);
  });
});
