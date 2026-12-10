import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeI18nConfig, lookupSource } from 'gt-i18n/internal';
import { setReactI18nCache } from '../../i18n-cache/singleton-operations';
import { I18nStore, PartialI18nStore } from '../I18nStore';
import type { ReactI18nCache } from '../../i18n-cache/ReactI18nCache';
import type { TranslateLookup } from '../storeTypes';
import { lookupTranslation, lookupUnderProvider } from '../utils/translations';

type TestGlobal = typeof globalThis & {
  __generaltranslation?: unknown;
};

function resetGTGlobals() {
  Reflect.deleteProperty(globalThis as TestGlobal, '__generaltranslation');
}

const lookupTranslationWithFallback = vi.fn();

function setup() {
  initializeI18nConfig({
    defaultLocale: 'en',
    locales: ['en', 'fr'],
  });
  setReactI18nCache({
    lookupTranslationWithFallback,
  } as unknown as ReactI18nCache);
}

// In development the cache rejects when the runtime API rejects the request
// (for example a 401 from an invalid dev API key). SSR fires these store
// methods without awaiting them, so a rejection here used to become an
// unhandled rejection that killed the dev server.
const rejectedKeyError = new Error(
  'Remote translation request failed: 401 Invalid API key'
);

const lookup: TranslateLookup = {
  locale: 'fr',
  content: 'Hello',
  options: { $format: 'ICU' },
};

describe('I18nStore runtime translation failure handling', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resetGTGlobals();
    vi.clearAllMocks();
    setup();
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('translate() resolves and logs when the runtime request is rejected', async () => {
    lookupTranslationWithFallback.mockRejectedValue(rejectedKeyError);
    const store = new I18nStore();

    await expect(store.translate(lookup)).resolves.toBeUndefined();

    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('401 Invalid API key')
    );
  });

  it('translate() does not emit a translate event for a failed request', async () => {
    lookupTranslationWithFallback.mockRejectedValue(rejectedKeyError);
    const store = new I18nStore();
    const listener = vi.fn();
    store.subscribeToTranslationEvents(listener);

    await store.translate(lookup);

    expect(listener).not.toHaveBeenCalled();
  });

  it('translate() logs an identical failure once across lookups', async () => {
    lookupTranslationWithFallback.mockRejectedValue(rejectedKeyError);
    const store = new I18nStore();

    await store.translate(lookup);
    await store.translate({ ...lookup, content: 'Goodbye' });

    expect(consoleError).toHaveBeenCalledTimes(1);
  });

  it('re-logs a failure after it is evicted from the bounded dedupe set', async () => {
    const store = new I18nStore();
    for (let i = 0; i <= 100; i++) {
      lookupTranslationWithFallback.mockRejectedValueOnce(
        new Error(`failure ${i}`)
      );
      await store.translate({ ...lookup, content: `message ${i}` });
    }
    expect(consoleError).toHaveBeenCalledTimes(101);

    lookupTranslationWithFallback.mockRejectedValueOnce(new Error('failure 0'));
    await store.translate(lookup);

    expect(consoleError).toHaveBeenCalledTimes(102);
  });

  it('logs distinct non-Error rejection reasons separately', async () => {
    const store = new I18nStore();

    lookupTranslationWithFallback.mockRejectedValueOnce({ code: 'A' });
    await store.translate({ ...lookup, content: 'm1' });
    lookupTranslationWithFallback.mockRejectedValueOnce({ code: 'B' });
    await store.translate({ ...lookup, content: 'm2' });
    expect(consoleError).toHaveBeenCalledTimes(2);

    lookupTranslationWithFallback.mockRejectedValueOnce(null);
    await store.translate({ ...lookup, content: 'm3' });
    lookupTranslationWithFallback.mockRejectedValueOnce(undefined);
    await store.translate({ ...lookup, content: 'm4' });
    expect(consoleError).toHaveBeenCalledTimes(4);

    lookupTranslationWithFallback.mockRejectedValueOnce({ code: 'A' });
    await store.translate({ ...lookup, content: 'm5' });
    expect(consoleError).toHaveBeenCalledTimes(4);
  });
});

describe('lookupUnderProvider', () => {
  const lookup = () => undefined;

  beforeEach(() => {
    resetGTGlobals();
    initializeI18nConfig({ defaultLocale: 'en', locales: ['en', 'fr'] });
  });

  it('is the source lookup in the default locale, unless the provider holds an entry for it', () => {
    expect(lookupUnderProvider('en', {}, lookup)).toBe(lookupSource);
    expect(lookupUnderProvider('en', { en: {} }, lookup)).toBe(lookupSource);
    expect(
      lookupUnderProvider('en', { en: { save: 'Save all' } }, lookup)
    ).toBe(lookup);
    expect(lookupUnderProvider('fr', {}, lookup)).toBe(lookup);
    expect(lookupUnderProvider('fr', { fr: {} }, lookup)).toBe(lookup);
  });

  it('counts the keys of a catalog once, however many components read it', () => {
    let counted = 0;
    const catalog = new Proxy<Record<string, string>>(
      { save: 'Save all' },
      {
        ownKeys(target) {
          counted++;
          return Reflect.ownKeys(target);
        },
      }
    );

    for (let components = 0; components < 3; components++) {
      expect(lookupUnderProvider('en', { en: catalog }, lookup)).toBe(lookup);
    }

    expect(counted).toBe(1);
  });
});

describe('lookupTranslation', () => {
  it('returns undefined without hashing when the snapshot has no catalog for the requested locale', () => {
    const throwingLookup = {
      locale: 'fr',
      get content(): string {
        throw new Error(
          'should not read or hash content when locale is missing'
        );
      },
      options: { $format: 'JSX' as const },
    };

    expect(lookupTranslation({}, throwingLookup)).toBeUndefined();
    expect(lookupTranslation(undefined, throwingLookup)).toBeUndefined();
  });
});

describe('I18nStore of a provider that holds part of a locale', () => {
  it('reads the shared cache only for what it has translated itself', async () => {
    resetGTGlobals();
    initializeI18nConfig({ defaultLocale: 'en', locales: ['en', 'fr'] });
    setReactI18nCache({
      lookupTranslation: () => 'Bonjour',
      lookupTranslationWithFallback: async () => 'Bonjour',
    } as unknown as ReactI18nCache);
    const store = new PartialI18nStore();

    expect(store.getTranslateSnapshot(lookup, {})).toBeUndefined();
    await store.translate(lookup);
    expect(store.getTranslateSnapshot(lookup, {})).toBe('Bonjour');
  });
});
