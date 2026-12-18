import { expect, it } from 'vitest';
import { checkCanaries, expectedEntryLocale } from '../runner/correctness.mjs';

const translated = '⟦fr⟧ Šçàààļéé ƀéééñçĥɱàààŕķ';
const catalog = JSON.stringify({ a: translated });

it.each([
  [
    'an RSC payload and a translations data block',
    `<script>self.__next_f.push([1,${JSON.stringify(catalog)}])</script><script type="application/json" data-gt-translations>${catalog}</script>`,
  ],
  [
    'a script whose end tag has attributes',
    `<script><span data-bench-canary="server">${translated}</span></script\t\n bar>`,
  ],
  [
    'a comment inside the canary element',
    `<span data-bench-canary="server"><!-- <span data-bench-canary="server">${translated}</span> --></span>`,
  ],
])('ignores a translated canary hidden in %s', (_, html) => {
  expect(
    checkCanaries({ html, expected: { server: translated }, label: 'fr' })
  ).toMatchObject([{ found: false }]);
});

it.each([
  [{}, 'fr'],
  [{ ignoreBrowserLocales: true }, 'en'],
  [{ pathConfig: { '/': { en: '/' } } }, 'en'],
  [{ pathConfig: { '/': '/' } }, 'en'],
  [{ pathConfig: { '/': { en: '' } } }, 'fr'],
  [{ pathConfig: { '/': { en: '/' } }, prefixDefaultLocale: true }, 'fr'],
  [{ pathConfig: { '/': { en: '/' } }, enableSmartRouting: false }, 'fr'],
  [{ pathConfig: { '/': { en: '/home' } } }, 'fr'],
  [{ localeRoutes: { fr: ['/dashboard'] } }, 'en'],
  [{ localeRoutes: { fr: ['/', '/dashboard'] } }, 'fr'],
  [{ localeRoutes: { 'fr-FR': ['/dashboard'] } }, 'en'],
  [{ localeRoutes: { FR: ['/dashboard'] } }, 'en'],
  [{ routeOverrides: { fr: ['/'] } }, undefined],
])('expects a fr request to / with %j to land on %s', (options, locale) => {
  expect(
    expectedEntryLocale(options, {
      defaultLocale: 'en',
      locales: ['fr', 'es'],
      requestedLocale: 'fr',
    })
  ).toBe(locale);
});
