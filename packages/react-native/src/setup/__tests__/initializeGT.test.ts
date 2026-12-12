import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashSource } from 'generaltranslation/id';
import {
  getLiveMessages,
  getReactI18nCache,
  getTranslationsSnapshot,
} from '@generaltranslation/react-core/pure';
import { initializeGT } from '../initializeGT';

// The setup creates the condition store from native storage and the device's languages, which only a device has.
const nativeStore = vi.hoisted(() => new Map<string, string>());
vi.mock('../../utils/getNativeLocales', () => ({
  getNativeLocales: () => ['es'],
}));
vi.mock('../../utils/nativeStore', () => ({
  nativeStoreGet: (key: string) => nativeStore.get(key) ?? null,
  nativeStoreSet: (key: string, value: string) => nativeStore.set(key, value),
}));

describe('initializeGT', () => {
  beforeEach(() => {
    Reflect.deleteProperty(globalThis, '__generaltranslation');
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, '__generaltranslation');
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('initializes the i18n config and cache for translation snapshots', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const loadTranslations = vi.fn(async () => ({
      greeting: 'Hola',
    }));

    initializeGT({
      defaultLocale: 'en',
      locales: ['en', 'es'],
      loadTranslations,
    });

    await expect(getTranslationsSnapshot('es')).resolves.toEqual({
      es: { greeting: 'Hola' },
    });
    expect(loadTranslations).toHaveBeenCalledWith('es');
  });

  it('creates the condition store from the saved locale, then the device’s languages, and saves a change', async () => {
    const { getLocale, setLocale } = await import('gt-i18n');
    const config = {
      defaultLocale: 'en',
      locales: ['en', 'es', 'fr'],
      loadTranslations: async () => ({}),
    };
    nativeStore.clear();
    initializeGT(config);
    expect(getLocale()).toBe('es');

    await setLocale('fr');
    expect(nativeStore.get('generaltranslation.locale')).toBe('fr');

    initializeGT(config);
    expect(getLocale()).toBe('fr');
  });

  it('reads the native cache in production each time a callback runs', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    nativeStore.clear();
    const key = hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' });
    initializeGT({
      defaultLocale: 'en',
      locales: ['en', 'es'],
      loadTranslations: async () => ({ [key]: 'Guardar' }),
    });
    const { setLocale } = await import('gt-i18n');
    const live = getLiveMessages();
    await setLocale('es');
    expect(live('Save')).toBe('Guardar');
    await setLocale('en');
    expect(live('Save')).toBe('Save');
  });

  it.each([{}, { cacheExpiryTime: 1000 }])(
    'keeps loaded and added translations for the life of the app with %o',
    async (expiry) => {
      vi.useFakeTimers();
      const loadTranslations = vi.fn(async () => ({ greeting: 'Hola' }));
      initializeGT({
        defaultLocale: 'en',
        locales: ['en', 'es'],
        ...expiry,
        loadTranslations,
      });
      await getTranslationsSnapshot('es');
      getReactI18nCache().updateTranslations({ es: { farewell: 'Adiós' } });

      // Longer than any translation cache expiry a server uses by default.
      vi.advanceTimersByTime(24 * 60 * 60_000);

      await expect(getTranslationsSnapshot('es')).resolves.toEqual({
        es: { greeting: 'Hola', farewell: 'Adiós' },
      });
      expect(loadTranslations).toHaveBeenCalledOnce();
      expect(getReactI18nCache().getCacheExpiryTime()).toBeNull();
    }
  );
});
