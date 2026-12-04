import { hashSource } from 'generaltranslation/id';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setReadonlyConditionStore } from '../../../condition-store/singleton-operations';
import type { ReactI18nCache } from '../../../i18n-cache/ReactI18nCache';
import {
  getReactI18nCache,
  setReactI18nCache,
} from '../../../i18n-cache/singleton-operations';
import { initializeI18nConfig } from '../../../setup/i18nConfig';
import { t } from '../t';

type TestGlobal = typeof globalThis & { __generaltranslation?: unknown };

const saveTree = 'Save';
const translations: Record<string, unknown> = {
  [hashSource({ source: saveTree, dataFormat: 'MESSAGE_TREE' })]: 'Enregistrer',
  [hashSource({
    source: saveTree,
    dataFormat: 'MESSAGE_TREE',
    context: 'button',
  })]: 'Sauvegarder',
};

// The calls a compiler emits for t`Save` and t`Hello, ${{ name }}!`, which
// the GT type leaves out.
const precomputed = t as unknown as (
  site: { $_hash: string; $_tree: unknown },
  values?: Record<string, unknown>
) => string;
const save = {
  $_hash: hashSource({ source: saveTree, dataFormat: 'MESSAGE_TREE' }),
  $_tree: saveTree,
};
const greeting = { $_hash: 'greeting', $_tree: ['Hello, ', ['name'], '!'] };

function setConditions(locale: string, enableI18n = true) {
  const store = {
    getLocale: vi.fn(() => locale),
    getRegion: () => undefined,
    getEnableI18n: vi.fn(() => enableI18n),
    setLocale: () => {},
    setRegion: () => {},
    setEnableI18n: () => {},
  };
  setReadonlyConditionStore(store);
  return store;
}

describe('react-core t', () => {
  beforeEach(() => {
    Reflect.deleteProperty(globalThis as TestGlobal, '__generaltranslation');
    setReactI18nCache({
      lookupTranslation: vi.fn(
        (locale: string, message: string, options: { $context?: string }) =>
          locale === 'fr'
            ? translations[
                hashSource({
                  source: message,
                  dataFormat: 'MESSAGE_TREE',
                  context: options.$context,
                })
              ]
            : undefined
      ),
    } as unknown as ReactI18nCache);
  });

  it('translates with the condition store locale', () => {
    initializeI18nConfig({ defaultLocale: 'en', locales: ['en', 'fr'] }, 'SPA');
    setConditions('fr');

    expect(t`Save`).toBe('Enregistrer');
    expect(t({ context: 'button' })`Save`).toBe('Sauvegarder');
    expect(precomputed(save)).toBe('Enregistrer');
    expect(precomputed(greeting, { name: 'Ada' })).toBe('Hello, Ada!');
  });

  it('renders the source when i18n is disabled', () => {
    initializeI18nConfig({ defaultLocale: 'en', locales: ['en', 'fr'] }, 'SPA');
    setConditions('fr', false);

    expect(t`Save`).toBe('Save');
    expect(precomputed(save)).toBe('Save');
  });

  it('renders a precomputed message in the default locale without a lookup', () => {
    initializeI18nConfig({ defaultLocale: 'en', locales: ['en', 'fr'] }, 'SPA');
    setConditions('en');

    expect(precomputed(save)).toBe('Save');
    expect(precomputed(greeting, { name: 'Ada' })).toBe('Hello, Ada!');
    expect(getReactI18nCache().lookupTranslation).not.toHaveBeenCalled();
  });

  it.each([
    ['enabled', true, 1],
    ['disabled', false, 0],
  ])(
    'reads the conditions of a precomputed message once when i18n is %s',
    (_name, enableI18n, localeReads) => {
      initializeI18nConfig(
        { defaultLocale: 'en', locales: ['en', 'fr'] },
        'SPA'
      );
      const store = setConditions('fr', enableI18n);

      expect(precomputed(save)).toBe(enableI18n ? 'Enregistrer' : 'Save');
      expect(store.getEnableI18n).toHaveBeenCalledTimes(1);
      expect(store.getLocale).toHaveBeenCalledTimes(localeReads);
    }
  );

  it('works at module level in an SPA, before any request scope', () => {
    initializeI18nConfig({ defaultLocale: 'en', locales: ['en', 'fr'] }, 'SPA');
    setConditions('fr');

    // A module-level constant, evaluated once at import time.
    const label = t`Save`;
    expect(label).toBe('Enregistrer');
  });

  it('rejects every call in server-rendered apps in development', () => {
    vi.stubEnv('NODE_ENV', 'development');
    initializeI18nConfig(
      { defaultLocale: 'en', locales: ['en', 'fr'] },
      'server-render'
    );
    setConditions('fr');

    try {
      expect(() => t`Save`).toThrow(
        /only available where one condition store keeps the locale/
      );
      expect(() => t({ context: 'button' })`Save`).toThrow(/Message: "Save"/);
      expect(() => precomputed(greeting, { name: 'Ada' })).toThrow(
        /only available where one condition store keeps the locale[^]*Message: "Hello, !"/
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('logs and renders the source in server-rendered apps in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    initializeI18nConfig(
      { defaultLocale: 'en', locales: ['en', 'fr'] },
      'server-render'
    );
    setConditions('fr');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      expect(t`Save`).toBe('Save');
      expect(t({ context: 'button' })`Save`).toBe('Save');
      expect(precomputed(save)).toBe('Save');
      expect(error).toHaveBeenCalledTimes(3);
      expect(error).toHaveBeenCalledWith(
        expect.stringContaining('use useGT()')
      );
    } finally {
      error.mockRestore();
      vi.unstubAllEnvs();
    }
  });
});
