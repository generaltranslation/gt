import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeI18nConfig } from 'gt-i18n/internal';
import { setReadonlyConditionStore } from '../../../condition-store/singleton-operations';
import { getFormatLocales } from '../getFormatLocales';
import { getShouldTranslate } from '../getShouldTranslate';

type TestGlobal = typeof globalThis & {
  __generaltranslation?: unknown;
};

function resetGTGlobals() {
  Reflect.deleteProperty(globalThis as TestGlobal, '__generaltranslation');
}

function setup({
  locale,
  locales = ['en', 'fr'],
  customMapping = {},
}: {
  locale: string;
  locales?: string[];
  customMapping?: Record<string, { code: string; name: string }>;
}) {
  initializeI18nConfig({
    defaultLocale: 'en',
    locales,
    customMapping,
  });
  setReadonlyConditionStore({
    getLocale: () => locale,
  });
}

describe('getShouldTranslate', () => {
  beforeEach(resetGTGlobals);
  afterEach(resetGTGlobals);

  it('returns false for the default locale', () => {
    setup({ locale: 'en' });

    expect(getShouldTranslate()).toBe(false);
  });

  it('returns true for supported non-default locales', () => {
    setup({ locale: 'fr' });

    expect(getShouldTranslate()).toBe(true);
  });

  it('returns true for custom mapped non-default locales', () => {
    setup({
      locale: 'brand-french',
      locales: ['en', 'fr', 'brand-french'],
      customMapping: {
        'brand-french': {
          code: 'fr',
          name: 'Brand French',
        },
      },
    });

    expect(getShouldTranslate()).toBe(true);
  });
});

describe('getFormatLocales', () => {
  beforeEach(resetGTGlobals);
  afterEach(resetGTGlobals);

  it('uses the locale alone when translation is required', () => {
    setup({ locale: 'en' });

    expect(getFormatLocales('fr')).toEqual(['fr']);
  });

  it('returns only the default locale when explicit locale does not require translation', () => {
    setup({ locale: 'de', locales: ['en', 'fr', 'de'] });

    expect(getFormatLocales('en')).toEqual(['en']);
  });
});
