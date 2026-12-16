import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeI18nConfig } from '@generaltranslation/react-core/pure';
import { isDevHotReloadEnabled } from 'gt-i18n/internal';
import { BrowserI18nCache } from '../BrowserI18nCache';

vi.mock('gt-i18n/internal', async (importOriginal) => {
  const actual = await importOriginal<typeof import('gt-i18n/internal')>();
  return {
    ...actual,
    isDevHotReloadEnabled: vi.fn(actual.isDevHotReloadEnabled),
  };
});

class RuntimeTranslationCache extends BrowserI18nCache {
  receiveRuntimeTranslation(locale: string, hash: string, translation: string) {
    // Simulate a completed runtime request without contacting GT services.
    this.onTranslationsCacheMiss?.({ locale, hash, translation });
  }
}

describe('BrowserI18nCache locale persistence', () => {
  beforeEach(() => {
    Reflect.deleteProperty(globalThis, '__generaltranslation');
    vi.stubEnv('NODE_ENV', 'development');
    vi.useFakeTimers();
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
  });

  afterEach(() => {
    vi.mocked(isDevHotReloadEnabled).mockReset();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    Reflect.deleteProperty(globalThis, '__generaltranslation');
  });

  it.each([true, false])(
    'restores runtime translations after cache recreation (aliases=%s)',
    async (aliases) => {
      const locale = aliases ? 'en-gb' : 'en-GB';
      initializeI18nConfig({
        defaultLocale: 'en-US',
        locales: ['en-US', locale],
        customMapping: aliases ? { 'en-gb': { code: 'en-GB' } } : {},
        projectId: 'test-project',
        apiKey: 'test-key',
      });
      const loadTranslations = vi.fn(async () => ({ existing: 'Built text' }));
      const cache = new RuntimeTranslationCache({ loadTranslations });
      expect(cache.isDevHotReloadJsx()).toBe(true);
      await expect(cache.loadTranslations(locale)).resolves.toEqual({
        existing: 'Built text',
      });

      cache.receiveRuntimeTranslation(locale, 'runtime', 'Runtime text');
      await vi.advanceTimersByTimeAsync(600);

      const reloadedCache = new RuntimeTranslationCache({ loadTranslations });
      await expect(reloadedCache.loadTranslations(locale)).resolves.toEqual({
        existing: 'Built text',
        runtime: 'Runtime text',
      });
      expect(loadTranslations).toHaveBeenLastCalledWith(locale);
    }
  );

  it('does not read localStorage in a build that does not validate catalog trees', async () => {
    initializeI18nConfig({
      defaultLocale: 'en-US',
      locales: ['en-US', 'en-GB'],
      projectId: 'test-project',
      apiKey: 'test-key',
    });
    const loadTranslations = vi.fn(async () => ({ existing: 'Built text' }));
    const cache = new RuntimeTranslationCache({ loadTranslations });
    await cache.loadTranslations('en-GB');
    cache.receiveRuntimeTranslation('en-GB', 'runtime', 'Stored text');
    await vi.advanceTimersByTimeAsync(600);

    // `vite build --mode development`: NODE_ENV is production, and the mode still turns dev hot reload on.
    vi.stubEnv('NODE_ENV', 'production');
    vi.mocked(isDevHotReloadEnabled).mockReturnValue(true);
    const built = new RuntimeTranslationCache({ loadTranslations });
    expect(built.isDevHotReloadJsx()).toBe(false);
    await expect(built.loadTranslations('en-GB')).resolves.toEqual({
      existing: 'Built text',
    });
  });
});
