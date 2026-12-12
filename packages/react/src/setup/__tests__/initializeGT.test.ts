import {
  afterEach,
  assert,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  getGlobalTranslationsSnapshot,
  getGT,
  getLiveMessages,
  getMessages,
  getReactI18nCache,
  getTranslationsSnapshot,
  t,
  updateGlobalTranslationsSnapshot,
} from '@generaltranslation/react-core/pure';
import { hashSource } from 'generaltranslation/id';
import { getLocale, onLocaleChange, setLocale } from 'gt-i18n';
import { createLookupOptions, hashContent } from 'gt-i18n/internal';
import { initializeGTSPA } from '../initializeGTSPA';
import { initializeGTSRA } from '../initializeGTSRA';
import { initializeGTSRAClient } from '../initializeGTSRAClient';

const config = { defaultLocale: 'en', locales: ['en', 'fr'] };
const options = createLookupOptions('fr', {}, 'ICU');
const helloHash = hashContent('Hello', options);
const goodbyeHash = hashContent('Goodbye', options);
// The hash a t template looks its message up by
const treeHash = (source: string) =>
  hashSource({ source, dataFormat: 'MESSAGE_TREE' });
// Longer than any translation cache expiry a server uses by default.
const A_DAY = 24 * 60 * 60_000;

const createLoader = () => vi.fn(async () => ({ [helloHash]: 'Bonjour' }));

function lookup(source: string) {
  return getReactI18nCache().lookupTranslation('fr', source, options);
}

describe('initializeGTSPA()', () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, '__generaltranslation');
    vi.unstubAllGlobals();
  });

  it('saves a locale set outside components and reloads, as useSetLocale() does: the next start loads it', async () => {
    Reflect.deleteProperty(globalThis, '__generaltranslation');
    const cookies: string[] = [];
    vi.stubGlobal('navigator', { languages: ['en'] });
    vi.stubGlobal('document', {
      get cookie() {
        return cookies.join('; ');
      },
      set cookie(value: string) {
        cookies.unshift(value.split(';')[0]!);
      },
    });
    const reload = vi.fn();
    vi.stubGlobal('window', { location: { reload } });
    const loadTranslations = createLoader();
    await initializeGTSPA({ ...config, loadTranslations });
    const listener = vi.fn();
    const stop = onLocaleChange(listener);

    await setLocale(getLocale());
    expect(reload).not.toHaveBeenCalled();

    await setLocale('fr');
    stop();

    expect(getLocale()).toBe('fr');
    expect(reload).toHaveBeenCalledOnce();
    expect(loadTranslations).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('translation cache expiry', () => {
  beforeEach(() => {
    Reflect.deleteProperty(globalThis, '__generaltranslation');
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { languages: ['fr'] });
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, '__generaltranslation');
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([{}, { cacheExpiryTime: 1000 }])(
    'initializeGTSPA() keeps loaded and registered translations with %o',
    async (expiry) => {
      const loadTranslations = vi.fn(async () => ({
        [treeHash('Hello')]: 'Bonjour',
      }));
      await initializeGTSPA({ ...config, ...expiry, loadTranslations });
      const cache = getReactI18nCache();
      cache.updateTranslations({ fr: { [treeHash('Goodbye')]: 'Au revoir' } });

      vi.advanceTimersByTime(A_DAY);

      expect(t`Hello`).toBe('Bonjour');
      expect(t`Goodbye`).toBe('Au revoir');
      await expect(cache.loadTranslations('fr')).resolves.toEqual({
        [treeHash('Hello')]: 'Bonjour',
        [treeHash('Goodbye')]: 'Au revoir',
      });
      expect(loadTranslations).toHaveBeenCalledOnce();
      expect(cache.getCacheExpiryTime()).toBeNull();
    }
  );

  it.each([{}, { cacheExpiryTime: 1000 }])(
    'the browser initializeGT() keeps loaded and hydrated translations with %o',
    async (expiry) => {
      const loadTranslations = createLoader();
      initializeGTSRAClient({ ...config, ...expiry, loadTranslations });
      const cache = getReactI18nCache();
      await cache.loadTranslations('fr');
      cache.updateTranslations({ fr: { [goodbyeHash]: 'Au revoir' } });

      vi.advanceTimersByTime(A_DAY);

      expect(lookup('Hello')).toBe('Bonjour');
      expect(lookup('Goodbye')).toBe('Au revoir');
      await cache.loadTranslations('fr');
      expect(loadTranslations).toHaveBeenCalledOnce();
      expect(cache.getCacheExpiryTime()).toBeNull();
    }
  );

  it('the server initializeGT() still expires a locale and loads it again', async () => {
    const loadTranslations = createLoader();
    initializeGTSRA({ ...config, loadTranslations });
    const cache = getReactI18nCache();
    await cache.loadTranslations('fr');
    cache.updateTranslations({ fr: { [goodbyeHash]: 'Au revoir' } });
    expect(lookup('Hello')).toBe('Bonjour');

    vi.advanceTimersByTime(A_DAY);

    expect(lookup('Hello')).toBeUndefined();
    await expect(cache.loadTranslations('fr')).resolves.toEqual({
      [helloHash]: 'Bonjour',
    });
    expect(loadTranslations).toHaveBeenCalledTimes(2);
  });

  it('the server initializeGT() uses the cacheExpiryTime it is given', async () => {
    initializeGTSRA({ ...config, cacheExpiryTime: 1000 });

    expect(getReactI18nCache().getCacheExpiryTime()).toBe(1000);
  });
});

describe('getTranslationsSnapshot() in a production browser', () => {
  const browserConfig = { defaultLocale: 'en', locales: ['en', 'fr', 'es'] };
  const translations = { fr: { [treeHash('Hello')]: 'Bonjour' } };
  const loadTranslations = vi.fn(async (locale: string) =>
    locale === 'fr' ? translations.fr : { [treeHash('Hello')]: 'Hola' }
  );

  beforeEach(() => {
    Reflect.deleteProperty(globalThis, '__generaltranslation');
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubGlobal('navigator', { languages: ['fr'] });
    loadTranslations.mockClear();
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, '__generaltranslation');
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('loads a locale for the browser initializeGT(), which creates no cache', async () => {
    initializeGTSRAClient({ ...browserConfig, loadTranslations });

    await expect(getTranslationsSnapshot('fr')).resolves.toEqual(translations);
    expect(() => getReactI18nCache()).toThrow();
  });

  it('loads the catalog for a configured alias inherited from Object.prototype', async () => {
    vi.stubGlobal('navigator', { languages: ['de'] });
    const load = vi.fn(async () => ({ [treeHash('Save')]: 'Speichern' }));
    initializeGTSRAClient({
      defaultLocale: 'en',
      locales: ['en', 'toString'],
      customMapping: { toString: { code: 'de' } },
      loadTranslations: load,
    });
    expect(getLocale()).toBe('toString');
    expect((await getGT())`Save`).toBe('Speichern');
    expect((await getMessages())('Save')).toBe('Speichern');
    expect(load.mock.calls).toEqual([['toString']]);
  });

  it('loads before switching in place and keeps a failed locale retryable', async () => {
    vi.stubGlobal('document', { cookie: '' });
    initializeGTSRAClient({ ...browserConfig, loadTranslations });
    const heard = vi.fn();
    const stop = onLocaleChange(heard);
    const live = getLiveMessages();
    expect(live('Hello')).toBe('Hello');
    const t = await getGT();
    expect(t`Hello`).toBe('Bonjour');
    loadTranslations.mockRejectedValueOnce(new Error('offline'));
    await expect(setLocale('es')).rejects.toThrow('offline');
    expect(getLocale()).toBe('fr');
    expect(live('Hello')).toBe('Bonjour');
    await setLocale('es');
    expect(live('Hello')).toBe('Hola');
    stop();
    expect((await getMessages())('Hello')).toBe('Hola');
    expect(t`Hello`).toBe('Bonjour');
    expect(heard.mock.calls).toEqual([['fr'], ['es']]);
    expect(loadTranslations.mock.calls).toEqual([['fr'], ['es'], ['es']]);
  });

  it('copies the loaded locale and loads others after initializeGTSPA()', async () => {
    await initializeGTSPA({ ...browserConfig, loadTranslations });

    const snapshot = await getTranslationsSnapshot('fr');
    assert.isDefined(snapshot.fr);
    snapshot.fr[treeHash('Hello')] = 'Salut';
    updateGlobalTranslationsSnapshot({
      fr: { [treeHash('Goodbye')]: 'Au revoir' },
    });

    await expect(getTranslationsSnapshot('fr')).resolves.toEqual({
      fr: {
        [treeHash('Hello')]: 'Bonjour',
        [treeHash('Goodbye')]: 'Au revoir',
      },
    });
    expect(translations.fr).toEqual({ [treeHash('Hello')]: 'Bonjour' });
    await expect(getTranslationsSnapshot('es')).resolves.toEqual({
      es: { [treeHash('Hello')]: 'Hola' },
    });
    expect(loadTranslations.mock.calls).toEqual([['fr'], ['es']]);
  });

  it('saves a locale the getter loads after a failed startup load', async () => {
    const errorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    loadTranslations.mockRejectedValueOnce(new Error('offline'));
    await initializeGTSPA({ ...browserConfig, loadTranslations });
    expect(getGlobalTranslationsSnapshot().fr).toBeUndefined();

    await Promise.all([
      getTranslationsSnapshot('fr'),
      getTranslationsSnapshot('fr'),
    ]);
    await expect(getTranslationsSnapshot('fr')).resolves.toEqual(translations);

    expect(getGlobalTranslationsSnapshot().fr).toEqual(translations.fr);
    expect(loadTranslations).toHaveBeenCalledTimes(2);
    errorSpy.mockRestore();
  });
});
