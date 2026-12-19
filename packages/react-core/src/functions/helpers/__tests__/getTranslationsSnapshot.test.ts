import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markStartedInSource } from 'gt-i18n/internal';
import { onLocaleChange } from 'gt-i18n';
import { setConditionStore } from '../../../condition-store/singleton-operations';
import { ReactI18nCache } from '../../../i18n-cache/ReactI18nCache';
import { setReactI18nCache } from '../../../i18n-cache/singleton-operations';
import { initializeI18nConfig } from '../../../setup/i18nConfig';
import { getReactI18nCache } from '../../../i18n-cache/singleton-operations';
import {
  getGlobalTranslationsSnapshot,
  setGlobalTranslationsSnapshot,
  setTranslationsSnapshotLoader,
  updateGlobalTranslationsSnapshot,
} from '../../../translations-snapshot/singleton-operations';
import {
  ensureGlobalTranslationsSnapshot,
  getLoadedSnapshotTranslations,
} from '../../../translations-snapshot/loadGlobalTranslationsSnapshot';
import {
  getTranslationsSnapshot,
  preloadTranslations,
} from '../getTranslationsSnapshot';

type TestGlobal = typeof globalThis & {
  __generaltranslation?: unknown;
};

function resetGTGlobals() {
  Reflect.deleteProperty(globalThis as TestGlobal, '__generaltranslation');
}

function setup(loadTranslations: (locale: string) => Promise<unknown>) {
  initializeI18nConfig(
    {
      defaultLocale: 'en',
      locales: ['en', 'es'],
    },
    'SPA'
  );
  setReactI18nCache(new ReactI18nCache({ loadTranslations }));
}

describe('getTranslationsSnapshot', () => {
  it('keys a configured alias by the identity used during hydration', async () => {
    initializeI18nConfig(
      {
        defaultLocale: 'en-us',
        locales: ['en-us', 'en-gb'],
      },
      'SPA'
    );
    const loadTranslations = vi.fn(async () => ({ hash: 'British text' }));
    setReactI18nCache(new ReactI18nCache({ loadTranslations }));

    await expect(getTranslationsSnapshot('en-gb')).resolves.toEqual({
      'en-gb': { hash: 'British text' },
    });
    expect(loadTranslations).toHaveBeenCalledWith('en-gb');
  });
  it('preserves explicit dialect loading outside supported app locales', async () => {
    initializeI18nConfig(
      { defaultLocale: 'en-US', locales: ['en-US', 'en'] },
      'SPA'
    );
    const loadTranslations = vi.fn(async () => ({ hash: 'British text' }));
    setReactI18nCache(new ReactI18nCache({ loadTranslations }));

    await expect(getTranslationsSnapshot('en-GB')).resolves.toEqual({
      'en-GB': { hash: 'British text' },
    });
    expect(loadTranslations).toHaveBeenCalledWith('en-GB');
  });
  let consoleWarnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resetGTGlobals();
    consoleWarnSpy = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    resetGTGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('returns the loaded translations keyed by locale', async () => {
    setup(async () => ({ hash1: 'hola' }));

    await expect(getTranslationsSnapshot('es')).resolves.toEqual({
      es: { hash1: 'hola' },
    });
    expect(consoleWarnSpy).not.toHaveBeenCalled();
  });

  it('production: copies a loaded locale and loads others without a cache', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    initializeI18nConfig(
      { defaultLocale: 'en', locales: ['en', 'es', 'fr'] },
      'SPA'
    );
    const loadTranslations = vi.fn(async () => ({ hash1: 'bonjour' }));
    setTranslationsSnapshotLoader({ loadTranslations });
    const global = { es: { hash1: 'hola' } };
    setGlobalTranslationsSnapshot(global);

    const snapshot = await getTranslationsSnapshot('es');
    expect(snapshot).toEqual({ es: { hash1: 'hola' } });
    expect(snapshot.es).not.toBe(global.es);
    await expect(getTranslationsSnapshot('fr')).resolves.toEqual({
      fr: { hash1: 'bonjour' },
    });
    expect(loadTranslations.mock.calls).toEqual([['fr']]);
  });

  it('adds a chunk without reading entries from earlier chunks', () => {
    setTranslationsSnapshotLoader({});
    updateGlobalTranslationsSnapshot({ fr: { save: 'Sauver' } });
    const snapshot = getGlobalTranslationsSnapshot();
    const read = vi.fn(() => 'Sauver');
    Object.defineProperty(snapshot.fr!, 'save', {
      enumerable: true,
      get: read,
    });

    updateGlobalTranslationsSnapshot({ fr: { open: 'Ouvrir' } });

    expect(read).not.toHaveBeenCalled();
    expect(snapshot.fr).toEqual({ save: 'Sauver', open: 'Ouvrir' });
  });

  it('production: keeps entries republished while a locale loads', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    initializeI18nConfig({ defaultLocale: 'en', locales: ['en', 'fr'] }, 'SPA');
    let finishLoad!: (translations: Record<string, string>) => void;
    setTranslationsSnapshotLoader({
      loadTranslations: () =>
        new Promise((resolve) => {
          finishLoad = resolve;
        }),
    });

    updateGlobalTranslationsSnapshot({
      fr: { shared: 'Sauver', old: 'Avant' },
    });
    const pending = ensureGlobalTranslationsSnapshot('fr');
    updateGlobalTranslationsSnapshot({ fr: { shared: 'Sauver' } });
    finishLoad({ shared: 'Enregistrer', old: 'Après', loaded: 'Ouvrir' });
    await pending;

    const expected = {
      fr: { shared: 'Sauver', old: 'Après', loaded: 'Ouvrir' },
    };
    await expect(getTranslationsSnapshot('fr')).resolves.toEqual(expected);
  });

  it('production: waits for a pending load when part of the locale has arrived', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    initializeI18nConfig({ defaultLocale: 'en', locales: ['en', 'fr'] }, 'SPA');
    let finishLoad!: (translations: Record<string, string>) => void;
    setTranslationsSnapshotLoader({
      loadTranslations: () =>
        new Promise((resolve) => {
          finishLoad = resolve;
        }),
    });

    const first = getTranslationsSnapshot('fr');
    updateGlobalTranslationsSnapshot({ fr: { shared: 'Sauver' } });
    const second = getTranslationsSnapshot('fr');
    finishLoad({ shared: 'Enregistrer', loaded: 'Ouvrir' });

    const expected = { fr: { shared: 'Sauver', loaded: 'Ouvrir' } };
    await expect(first).resolves.toEqual(expected);
    await expect(second).resolves.toEqual(expected);
  });

  it('production: retries a failed full load even with a partial provider snapshot', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    initializeI18nConfig({ defaultLocale: 'en', locales: ['en', 'fr'] });
    const store = { getLocale: () => 'fr', setLocale: () => {} };
    setConditionStore(store);
    markStartedInSource(store);
    const listener = vi.fn();
    const stop = onLocaleChange(listener);
    const loadTranslations = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ shared: 'Enregistrer', loaded: 'Ouvrir' });
    setTranslationsSnapshotLoader({ loadTranslations });
    updateGlobalTranslationsSnapshot({
      fr: { shared: 'Sauver', extra: 'Fermer' },
    });

    await expect(ensureGlobalTranslationsSnapshot('fr')).rejects.toThrow(
      'offline'
    );
    expect(getLoadedSnapshotTranslations('fr')).toBeUndefined();
    expect(listener).not.toHaveBeenCalled();
    await ensureGlobalTranslationsSnapshot('fr');
    stop();
    expect(getLoadedSnapshotTranslations('fr')).toEqual({
      shared: 'Enregistrer',
      loaded: 'Ouvrir',
      extra: 'Fermer',
    });
    expect(listener.mock.calls).toEqual([['fr']]);
  });

  it('production: a pending load cannot publish into a later setup', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    initializeI18nConfig({ defaultLocale: 'en', locales: ['en', 'fr'] });
    let finish!: (table: Record<string, string>) => void;
    setTranslationsSnapshotLoader({
      loadTranslations: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });
    const pending = ensureGlobalTranslationsSnapshot('fr');
    setTranslationsSnapshotLoader({
      loadTranslations: async () => ({ hash: 'Sauver' }),
    });
    await ensureGlobalTranslationsSnapshot('fr');
    finish({ hash: 'Enregistrer', extra: 'Ouvrir' });
    await pending;
    expect(getGlobalTranslationsSnapshot()).toEqual({ fr: { hash: 'Sauver' } });
  });

  it('production: omits a failed cache load so the next read and hydration retry', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const serverLoad = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ hash1: 'hola' });
    setup(serverLoad);

    const ssrSnapshot = await getTranslationsSnapshot('es');
    expect(ssrSnapshot).toEqual({});
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      expect.stringContaining('"es"')
    );
    await expect(getTranslationsSnapshot('es')).resolves.toEqual({
      es: { hash1: 'hola' },
    });

    // Hydrate a production browser with the failed SSR snapshot: the missing
    // locale triggers the browser loader instead of being treated as loaded.
    resetGTGlobals();
    initializeI18nConfig({ defaultLocale: 'en', locales: ['en', 'es'] }, 'SPA');
    const browserLoad = vi.fn(async () => ({ hash1: 'hola' }));
    setTranslationsSnapshotLoader({ loadTranslations: browserLoad });
    setGlobalTranslationsSnapshot(ssrSnapshot);

    await expect(getTranslationsSnapshot('es')).resolves.toEqual({
      es: { hash1: 'hola' },
    });
    expect(browserLoad).toHaveBeenCalledWith('es');
  });

  it('production: keeps a valid empty catalog cached', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const loadTranslations = vi.fn(async () => ({}));
    setup(loadTranslations);

    await expect(getTranslationsSnapshot('es')).resolves.toEqual({ es: {} });
    await expect(getTranslationsSnapshot('es')).resolves.toEqual({ es: {} });
    expect(loadTranslations).toHaveBeenCalledTimes(1);
    expect(consoleWarnSpy).not.toHaveBeenCalled();
  });

  it('development: omits the locale and warns when the loader fails', async () => {
    // Reproduces gt#1937: a translation file that does not exist yet must not
    // crash the caller (eg a TanStack Start route loader) with a 500
    vi.stubEnv('NODE_ENV', 'development');
    setup(() =>
      Promise.reject(new Error("Cannot find module './_gt/es.json'"))
    );

    await expect(getTranslationsSnapshot('es')).resolves.toEqual({});
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      expect.stringContaining('"es"')
    );
  });

  it('development: retries the loader and recovers after a failed load', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const loadTranslations = vi
      .fn()
      .mockRejectedValueOnce(new Error("Cannot find module './_gt/es.json'"))
      .mockResolvedValue({ hash1: 'hola' });
    setup(loadTranslations);

    await expect(getTranslationsSnapshot('es')).resolves.toEqual({});
    await expect(getTranslationsSnapshot('es')).resolves.toEqual({
      es: { hash1: 'hola' },
    });
    expect(loadTranslations).toHaveBeenCalledTimes(2);
  });

  it('preloads a locale into the cache without copying its table out', async () => {
    const loadTranslations = vi.fn(async () => ({ hash1: 'hola' }));
    setup(loadTranslations);
    const copiedOut = [
      vi.spyOn(getReactI18nCache(), 'loadTranslations'),
      vi.spyOn(getReactI18nCache(), 'getLoadedTranslations'),
    ];

    await expect(preloadTranslations('es')).resolves.toBeUndefined();
    await expect(preloadTranslations('en')).resolves.toBeUndefined();
    expect(loadTranslations.mock.calls).toEqual([['es']]);
    for (const copy of copiedOut) expect(copy).not.toHaveBeenCalled();
    expect(
      getReactI18nCache().lookupTranslation('es', 'hello', {
        $format: 'STRING',
        $_hash: 'hash1',
      })
    ).toBe('hola');
    expect(consoleWarnSpy).not.toHaveBeenCalled();
  });

  it('development: warns when a preload fails, and the next one retries', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const loadTranslations = vi
      .fn()
      .mockRejectedValueOnce(new Error("Cannot find module './_gt/es.json'"))
      .mockResolvedValue({ hash1: 'hola' });
    setup(loadTranslations);

    await expect(preloadTranslations('es')).resolves.toBeUndefined();
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      expect.stringContaining('"es"')
    );
    await preloadTranslations('es');
    expect(loadTranslations).toHaveBeenCalledTimes(2);
    expect(consoleWarnSpy).toHaveBeenCalledTimes(1);
  });
});
