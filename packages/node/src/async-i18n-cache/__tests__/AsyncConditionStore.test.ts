import { AsyncLocalStorage } from 'node:async_hooks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getI18nConfig,
  I18nCache,
  initializeI18nConfig,
  setI18nCache,
} from 'gt-i18n/internal';
import { AsyncConditionStore } from '../AsyncConditionStore';

type TestGlobal = typeof globalThis & {
  __generaltranslation?: unknown;
};

function resetGTGlobals() {
  Reflect.deleteProperty(globalThis as TestGlobal, '__generaltranslation');
}

describe('AsyncConditionStore', () => {
  afterEach(() => {
    resetGTGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  function setTestCache() {
    resetGTGlobals();
    initializeI18nConfig({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
    });
    setI18nCache(
      new I18nCache({
        defaultLocale: 'en',
        locales: ['en', 'fr'],
      })
    );
  }

  it('throws when reading the locale outside a scoped context', () => {
    setTestCache();
    const store = new AsyncConditionStore({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
    });

    expect(() => store.getLocale()).toThrow(
      'AsyncConditionStore: getLocale() called outside of a withGT() scope.'
    );
  });

  it('warns and falls back outside a scoped context in production', () => {
    setTestCache();
    vi.stubEnv('NODE_ENV', 'production');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = new AsyncConditionStore({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
    });

    expect(store.getLocale()).toBe('en');
    expect(warnSpy).toHaveBeenCalledWith(
      'AsyncConditionStore: getLocale() called outside of a withGT() scope.'
    );
  });

  it('returns the scoped locale inside run()', () => {
    setTestCache();
    const store = new AsyncConditionStore({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
    });

    expect(store.run('fr', () => store.getLocale())).toBe('fr');
  });

  it('resolves the locale once when run() enters the scope', () => {
    setTestCache();
    const resolveSpy = vi.spyOn(getI18nConfig(), 'resolveSupportedLocale');
    const store = new AsyncConditionStore();

    expect(
      store.run('FR', () => [store.getLocale(), store.getLocale()])
    ).toEqual(['fr', 'fr']);
    expect(resolveSpy).toHaveBeenCalledTimes(1);
    expect(resolveSpy).toHaveBeenCalledWith('FR');
  });

  it('returns the locale an injected AsyncLocalStorage holds as written', () => {
    setTestCache();
    const storage = new AsyncLocalStorage<{ locale: string }>();
    const store = new AsyncConditionStore({ store: storage });

    expect(storage.run({ locale: 'fr' }, () => store.getLocale())).toBe('fr');
    expect(storage.run({ locale: 'FR' }, () => store.getLocale())).toBe('FR');
  });
});
