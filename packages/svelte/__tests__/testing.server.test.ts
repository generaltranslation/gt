import { hashSource } from 'generaltranslation/id';
import { render } from 'svelte/server';
import { expect, it, vi } from 'vitest';
import * as main from '../src/index';
import * as spa from '../src/spa';
import * as testing from '../src/testing';
import Strings from './fixtures/Strings.svelte';
import { withoutComments } from './helpers';

it('replaces both application entries and renders a fixed catalog without a provider or loader', async () => {
  const mock: typeof main & typeof spa = testing;
  expect(Object.keys(mock).sort()).toEqual(
    [...Object.keys(main), ...Object.keys(spa)].sort()
  );
  const loadTranslations = vi.fn(async () => ({}));
  const hash = hashSource({ source: 'Saved', dataFormat: 'MESSAGE_TREE' });
  testing.initializeGT({
    defaultLocale: 'en',
    locale: 'fr',
    localeCookieName: 'app-locale',
    translations: { fr: { [hash]: 'Enregistré' } },
    loadTranslations,
  });
  expect(
    testing.parseLocale({ headers: new Headers({ cookie: 'app-locale=fr' }) })
  ).toBe('fr');
  await testing.setLocale('en');
  expect(withoutComments(render(Strings).body)).toContain(
    '<p class="msg">Enregistré</p>'
  );
  expect(testing.t`Saved`).toBe('Enregistré');
  expect((await testing.getMessages())(testing.msg`Saved`)).toBe('Enregistré');
  expect(await testing.tx`Missing`).toBe('Missing');
  await testing.initializeGTSPA({ defaultLocale: 'en', loadTranslations });
  expect(testing.t`Saved`).toBe('Saved');
  expect(loadTranslations).not.toHaveBeenCalled();
});

it('resolves tx locale overrides from the test catalogs only', async ({
  onTestFinished,
}) => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  const loadTranslations = vi.fn(async () => ({}));
  const hash = hashSource({ source: 'Saved', dataFormat: 'MESSAGE_TREE' });
  testing.initializeGT({
    defaultLocale: 'en',
    locale: 'fr',
    locales: ['fr', 'de'],
    translations: {
      fr: { [hash]: 'Enregistré' },
      de: { [hash]: 'Gespeichert' },
    },
    loadTranslations,
  });

  const t = await testing.getGT('de');
  expect(t`Saved`).toBe('Gespeichert');
  expect(await testing.tx({ locale: 'en' })`Saved`).toBe('Saved');
  expect(await testing.tx({ locale: 'fr' })`Saved`).toBe('Enregistré');
  expect(await testing.tx({ locale: 'es' })`Saved`).toBe('Saved');
  expect(await testing.tx({ locale: 'de' })`Saved`).toBe('Gespeichert');
  expect(await testing.tx({ locale: 'de' })`Missing`).toBe('Missing');
  expect(await testing.tx`Saved`).toBe('Enregistré');
  expect(loadTranslations).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
