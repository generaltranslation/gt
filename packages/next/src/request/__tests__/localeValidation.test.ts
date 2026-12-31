import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getI18nConfig, initializeI18nConfig } from 'gt-i18n/internal';
import {
  AsyncConditionStore,
  getAsyncConditionStore,
  setAsyncConditionStore,
} from '../../condition-store/AsyncConditionStore';
import { isLocaleSupported, resolveLocaleOrDefault } from '../localeValidation';
import { registerLocale } from '../registerLocale';

const { renderScope } = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks');
  return { renderScope: new AsyncLocalStorage<Map<unknown, unknown>>() };
});

/** Stands in for React's cache(): one result per render, none outside one. */
function renderCache<T>(fn: () => T): () => T {
  return () => {
    const scope = renderScope.getStore();
    if (!scope) return fn();
    if (!scope.has(fn)) scope.set(fn, fn());
    return scope.get(fn) as T;
  };
}

function inRender<T>(fn: () => Promise<T>): Promise<T> {
  return renderScope.run(new Map(), fn);
}

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  cache: renderCache,
}));

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'accept-language': 'fr-FR,fr;q=0.9' }),
  cookies: vi.fn(async () => ({ get: () => undefined })),
}));

type TestGlobal = typeof globalThis & {
  __generaltranslation?: {
    i18n?: {
      conditionStore?: unknown;
      i18nConfig?: unknown;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
};

function resetI18nConfigGlobal() {
  const globalObj = globalThis as TestGlobal;
  if (globalObj.__generaltranslation?.i18n) {
    Reflect.deleteProperty(
      globalObj.__generaltranslation.i18n,
      'conditionStore'
    );
    Reflect.deleteProperty(globalObj.__generaltranslation.i18n, 'i18nConfig');
  }
}

function setupI18nConfig({
  defaultLocale = 'en',
  locales = ['en', 'fr'],
}: {
  defaultLocale?: string;
  locales?: string[];
} = {}) {
  resetI18nConfigGlobal();
  initializeI18nConfig({ defaultLocale, locales });
}

describe('locale validation', () => {
  const originalDisableInvalidLocaleWarning =
    process.env._GENERALTRANSLATION_DISABLE_INVALID_LOCALE_WARNING;
  let consoleWarnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env._GENERALTRANSLATION_DISABLE_INVALID_LOCALE_WARNING;
    setupI18nConfig();
    setAsyncConditionStore(
      new AsyncConditionStore({
        getLocale: async () => 'fr',
      })
    );
    consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    if (originalDisableInvalidLocaleWarning === undefined) {
      delete process.env._GENERALTRANSLATION_DISABLE_INVALID_LOCALE_WARNING;
    } else {
      process.env._GENERALTRANSLATION_DISABLE_INVALID_LOCALE_WARNING =
        originalDisableInvalidLocaleWarning;
    }
    consoleWarnSpy.mockRestore();
    resetI18nConfigGlobal();
  });

  it('negotiates the request language without consulting cookies when disabled', async () => {
    const { cookies } = await import('next/headers');
    vi.stubEnv('_GENERALTRANSLATION_COOKIES', 'false');
    try {
      await expect(new AsyncConditionStore({}).getLocale()).resolves.toBe('fr');
      expect(cookies).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('returns supported locales without warning', () => {
    expect(resolveLocaleOrDefault('fr')).toBe('fr');

    expect(consoleWarnSpy).not.toHaveBeenCalled();
  });

  it('falls back to the default locale for invalid request locales', () => {
    expect(resolveLocaleOrDefault('llms.txt')).toBe('en');

    expect(consoleWarnSpy).toHaveBeenCalledWith(
      expect.stringContaining('Locale "llms.txt" is not valid')
    );
  });

  it('does not warn for invalid request locales when disabled by env', () => {
    process.env._GENERALTRANSLATION_DISABLE_INVALID_LOCALE_WARNING = 'true';

    expect(resolveLocaleOrDefault('llms.txt')).toBe('en');

    expect(consoleWarnSpy).not.toHaveBeenCalled();
  });

  it('falls back to the default locale for unsupported request locales', () => {
    expect(resolveLocaleOrDefault('de')).toBe('en');

    expect(consoleWarnSpy).toHaveBeenCalledWith(
      expect.stringContaining('Locale "de" is not valid or is not supported')
    );
  });

  it('resolves supported locales with non-standard casing', () => {
    setupI18nConfig({ locales: ['en', 'zh-CN'] });

    expect(resolveLocaleOrDefault('ZH-cn')).toBe('zh-CN');

    expect(consoleWarnSpy).not.toHaveBeenCalled();
  });

  it('does not warn when no request locale is available', () => {
    expect(resolveLocaleOrDefault(undefined)).toBe('en');

    expect(consoleWarnSpy).not.toHaveBeenCalled();
  });

  it('checks if a locale is supported by the gt-next config', () => {
    expect(isLocaleSupported('fr')).toBe(true);
    expect(isLocaleSupported('llms.txt')).toBe(false);
  });

  it('falls back when registering an unsupported locale', async () => {
    registerLocale('llms.txt');

    await expect(getAsyncConditionStore().getLocale()).resolves.toBe('en');
  });

  it('matches the built-in request candidates once', async () => {
    const determineLocale = vi.spyOn(getI18nConfig(), 'determineLocale');

    await expect(new AsyncConditionStore({}).getLocale()).resolves.toBe('fr');

    expect(determineLocale.mock.calls).toEqual([[['fr-FR', 'fr']]]);
  });

  it('reads the locale once per render, and a registered locale still wins', async () => {
    const getLocale = vi
      .fn<() => Promise<string>>()
      .mockResolvedValueOnce('fr')
      .mockResolvedValueOnce('llms.txt')
      .mockResolvedValue('fr');
    const store = new AsyncConditionStore({ getLocale });
    setAsyncConditionStore(store);
    const render = () =>
      inRender(() => Promise.all([store.getLocale(), store.getLocale()]));

    await expect(Promise.all([render(), render()])).resolves.toEqual([
      ['fr', 'fr'],
      ['en', 'en'],
    ]);
    expect(getLocale).toHaveBeenCalledTimes(2);
    expect(consoleWarnSpy).toHaveBeenCalledOnce();
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      expect.stringContaining('Locale "llms.txt" is not valid')
    );

    await inRender(async () => {
      await expect(store.getLocale()).resolves.toBe('fr');
      registerLocale('en');
      await expect(store.getLocale()).resolves.toBe('en');
    });
  });

  it('reads the locale on every call when React has no cache', async () => {
    vi.resetModules();
    vi.doMock('react', () => ({ cache: undefined }));
    try {
      const { AsyncConditionStore: UncachedStore } =
        await import('../../condition-store/AsyncConditionStore');
      const getLocale = vi.fn(async () => 'fr');
      const store = new UncachedStore({ getLocale });

      await inRender(() => Promise.all([store.getLocale(), store.getLocale()]));

      expect(getLocale).toHaveBeenCalledTimes(2);
    } finally {
      vi.doUnmock('react');
      vi.resetModules();
    }
  });
});
