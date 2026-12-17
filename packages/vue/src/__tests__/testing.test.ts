import { hashSource } from 'generaltranslation/id';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { expect, it, vi } from 'vitest';
import * as main from '../index';
import * as spa from '../spa';
import * as testing from '../testing';
import { stripFragmentMarkers } from './testUtils';

it('replaces both application entries and renders a fixed catalog without a plugin or loader', async () => {
  const mock: typeof main & typeof spa = testing;
  expect(Object.keys(mock).sort()).toEqual(
    [...Object.keys(main), ...Object.keys(spa)].sort()
  );
  const loadTranslations = vi.fn(async () => ({}));
  const message = hashSource({ source: 'Saved', dataFormat: 'MESSAGE_TREE' });
  const rich = hashSource({ source: 'Save', dataFormat: 'JSX' });
  testing.initializeGT({
    defaultLocale: 'en',
    locale: 'fr',
    locales: ['fr', 'de', 'es-ES'],
    localeMatcher: 'lookup',
    localeCookieName: 'app-locale',
    translations: {
      fr: { [message]: 'Enregistré', [rich]: 'Enregistrer' },
      de: { [message]: 'Gespeichert' },
    },
    loadTranslations,
  });
  expect(
    testing.parseLocale({ headers: new Headers({ cookie: 'app-locale=fr' }) })
  ).toBe('fr');
  expect(testing.getLocales()).toEqual(['en', 'fr', 'de', 'es-ES']);
  expect(
    testing.parseLocale({ headers: new Headers({ 'accept-language': 'es' }) })
  ).toBe('en');
  expect(await testing.getTranslationsSnapshot('de')).toEqual({
    de: { [message]: 'Gespeichert' },
  });
  await testing.setLocale('en');
  const App = () => [
    testing.useGT()`Saved`,
    '|',
    h(testing.T, null, () => 'Save'),
  ];
  expect(stripFragmentMarkers(await renderToString(createSSRApp(App)))).toBe(
    'Enregistré|Enregistrer'
  );
  expect(testing.t`Saved`).toBe('Enregistré');
  expect((await testing.getMessages())(testing.msg`Saved`)).toBe('Enregistré');
  const plugin = await testing.initializeGTSPA({
    defaultLocale: 'en',
    loadTranslations,
  });
  expect(
    stripFragmentMarkers(await renderToString(createSSRApp(App).use(plugin)))
  ).toBe('Saved|Save');
  expect(loadTranslations).not.toHaveBeenCalled();
});
