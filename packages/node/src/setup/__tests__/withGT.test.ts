import { describe, expect, it, beforeEach, vi } from 'vitest';
import { getLocale, getLocales, gtFallback, mFallback } from 'gt-i18n';
import { getRequestLocale } from '../../helpers/getRequestLocale';
import { initializeGT } from '../initializeGT';
import { withGT } from '../withGT';
import {
  GtInternalRuntimeTranslateJsx,
  GtInternalRuntimeTranslateString,
  I18nCache,
  I18nConfig,
  createConditionStoreSingleton,
  getGT,
  getGTInternal,
  getI18nCache,
  getI18nConfig,
  getMessages,
  getTranslationsInternal,
  interpolateMessage,
  setI18nCache,
  setI18nConfig,
  tx,
  txInternal,
} from 'gt-i18n/internal';
import type { ReadonlyConditionStoreInterface } from 'gt-i18n/internal/types';
import { hashSource } from 'generaltranslation/id';

type TestGlobal = typeof globalThis & {
  __generaltranslation?: { i18n?: { i18nConfig?: I18nConfig } };
};

// Reads the condition store the way another integration's own accessor does.
const readOtherStore = () =>
  createConditionStoreSingleton<ReadonlyConditionStoreInterface>(
    'condition store missing'
  ).getConditionStore();

function resetGTGlobals() {
  Reflect.deleteProperty(globalThis as TestGlobal, '__generaltranslation');
}

let otherCache: I18nCache | undefined;

// Sets up the global slots the way another integration, such as gt-next, does.
function initializeOtherIntegration(
  loadTranslations: (
    locale: string
  ) => Promise<Record<string, string>> = async () => translateHello('Hallo')()
) {
  setI18nConfig(
    new I18nConfig({ defaultLocale: 'en-US', locales: ['en-US', 'de'] })
  );
  otherCache = new I18nCache({
    dictionary: { otherOnly: 'Title' },
    loadDictionary: async (locale: string) =>
      locale === 'de' ? { otherOnly: 'Titel' } : {},
    loadTranslations,
  });
  setI18nCache(otherCache);
  const store: ReadonlyConditionStoreInterface = {
    getLocale: () => 'de',
    getRegion: () => undefined,
    getEnableI18n: () => true,
    setLocale: () => {},
    setRegion: () => {},
    setEnableI18n: () => {},
  };
  createConditionStoreSingleton<ReadonlyConditionStoreInterface>(
    'condition store missing'
  ).setConditionStore(store);
}

// Translates 'Hello' for the gt() (ICU), tx() (string) and JSX lookups.
const translateHello = (text: string) => () => ({
  [hashSource({ source: 'Hello', dataFormat: 'ICU' })]: text,
  [hashSource({ source: 'Hello', dataFormat: 'STRING' })]: text,
  [hashSource({ source: 'Hello', dataFormat: 'JSX' })]: text,
});

const helloInFrench = () => ({
  [hashSource({ source: 'Hello', dataFormat: 'STRING' })]: 'Bonjour',
});

describe('withGT', () => {
  beforeEach(() => {
    resetGTGlobals();
    initializeGT({
      defaultLocale: 'en-US',
      locales: ['en-US', 'fr', 'es'],
    });
  });

  it('sets the current locale for the callback context', () => {
    const locale = withGT('fr', () => getLocale());

    expect(locale).toBe('fr');
  });

  it('preserves the current locale through async work', async () => {
    const locale = await withGT('es', async () => {
      await Promise.resolve();
      return getLocale();
    });

    expect(locale).toBe('es');
  });

  it('preserves same-language default locale dialects', () => {
    resetGTGlobals();
    initializeGT({
      defaultLocale: 'pt-BR',
      locales: ['pt', 'fr'],
    });

    const locale = withGT('pt-BR', () => getLocale());

    expect(locale).toBe('pt-BR');
  });

  it('allows explicit runtime locale to override the callback context', async () => {
    resetGTGlobals();
    initializeGT({
      defaultLocale: 'en-US',
      locales: ['en-US', 'fr'],
      loadTranslations: helloInFrench,
    });

    await expect(
      withGT('en-US', () => tx('Hello', { $locale: 'fr' }))
    ).resolves.toBe('Bonjour');
  });

  it('fills the global slots when no other integration sets them', () => {
    expect(getLocales()).toEqual(['en-US', 'fr', 'es']);
    // An older copy of gt-i18n reads the slot directly.
    expect(
      (
        globalThis as TestGlobal
      ).__generaltranslation?.i18n?.i18nConfig?.getLocales()
    ).toEqual(['en-US', 'fr', 'es']);
  });

  it('keeps concurrent callbacks on their own locales', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = withGT('fr', async () => {
      await gate;
      return getLocale();
    });
    const second = withGT('es', async () => {
      release();
      await Promise.resolve();
      return getLocale();
    });

    await expect(Promise.all([first, second])).resolves.toEqual(['fr', 'es']);
  });

  it('keeps the state a callback started with when initializeGT() runs again', async () => {
    const seen = await withGT('es', async () => {
      initializeGT({ defaultLocale: 'en-US', locales: ['en-US', 'de'] });
      await Promise.resolve();
      return {
        locales: getLocales(),
        requestLocale: getRequestLocale({
          headers: { 'accept-language': 'es' },
        }),
        nestedLocale: withGT('es', () => getLocale()),
      };
    });

    expect(seen).toEqual({
      locales: ['en-US', 'fr', 'es'],
      requestLocale: 'es',
      nestedLocale: 'es',
    });
    expect(getLocales()).toEqual(['en-US', 'de']);
  });

  it.each([
    ['before', initializeOtherIntegration, () => {}],
    ['after', () => {}, initializeOtherIntegration],
  ])(
    'keeps its state apart from an integration initialized %s it',
    async (_order, initializeBefore, initializeAfter) => {
      resetGTGlobals();
      initializeBefore();
      initializeGT({
        defaultLocale: 'en-US',
        locales: ['en-US', 'fr'],
        loadTranslations: helloInFrench,
      });
      initializeAfter();

      await expect(withGT('fr', () => tx('Hello'))).resolves.toBe('Bonjour');
      expect(withGT('fr', () => getLocales())).toEqual(['en-US', 'fr']);
      // The other integration's own reads keep its state, as gt-next's request locale and provider do.
      expect(withGT('fr', () => readOtherStore().getLocale())).toBe('de');
      expect(withGT('fr', () => getI18nConfig().getLocales())).toEqual([
        'en-US',
        'de',
      ]);
      expect(withGT('fr', () => getI18nCache())).toBe(otherCache);
      expect(getRequestLocale({ headers: { 'accept-language': 'fr' } })).toBe(
        'fr'
      );
      expect(getLocale()).toBe('de');
      expect(getLocales()).toEqual(['en-US', 'de']);
    }
  );

  it.each([
    [
      'throws',
      () => {
        throw new Error('boom');
      },
    ],
    [
      'rejects',
      async () => {
        throw new Error('boom');
      },
    ],
  ])(
    "leaves the other integration's state in place after a callback that %s",
    async (_how, callback) => {
      resetGTGlobals();
      initializeOtherIntegration();
      initializeGT({ defaultLocale: 'en-US', locales: ['en-US', 'fr'] });

      await expect(async () => withGT('fr', callback)).rejects.toThrow('boom');
      expect(getLocale()).toBe('de');
      expect(getLocales()).toEqual(['en-US', 'de']);
    }
  );

  it("uses gt-node's default locale inside withGT when another integration owns the global config", async () => {
    resetGTGlobals();
    initializeGT({
      defaultLocale: 'fr',
      locales: ['fr', 'en-US'],
      loadTranslations: () => ({
        [hashSource({ source: 'Salut', dataFormat: 'STRING' })]: 'Hi',
      }),
    });
    initializeOtherIntegration();

    await expect(withGT('fr', () => tx('Salut'))).resolves.toBe('Salut');
    await expect(withGT('en-US', () => tx('Salut'))).resolves.toBe('Hi');
  });

  it("lets another integration's own translation functions keep its project inside withGT", async () => {
    resetGTGlobals();
    initializeOtherIntegration();
    initializeGT({
      defaultLocale: 'en-US',
      locales: ['en-US', 'de'],
      loadTranslations: translateHello('Hallo von gt-node'),
    });
    // gt-next and gt-tanstack-start translate through these with their own request conditions.
    const request = { locale: 'de', enableI18n: true };

    const seen = await withGT('de', async () => {
      const otherGt = await getGTInternal(request);
      const otherT = await getTranslationsInternal(request);
      return {
        otherGt: otherGt('Hello'),
        otherDictionary: otherT('otherOnly'),
        otherTx: await txInternal({
          ...request,
          content: 'Hello',
          options: {},
        }),
        nodeGt: (await getGT())('Hello'),
        nodeMessages: (await getMessages())('Hello'),
        nodeTx: await tx('Hello'),
      };
    });

    expect(seen).toEqual({
      otherGt: 'Hallo',
      otherDictionary: 'Titel',
      otherTx: 'Hallo',
      nodeGt: 'Hallo von gt-node',
      nodeMessages: 'Hallo von gt-node',
      nodeTx: 'Hallo von gt-node',
    });
  });

  it('keeps compiler-generated prefetches on the project of the running callback', async () => {
    resetGTGlobals();
    const otherLoader = vi.fn(async () => translateHello('Hallo')());
    const nodeLoader = vi.fn(async () => translateHello('Hallo von gt-node')());
    initializeOtherIntegration(otherLoader);
    initializeGT({
      defaultLocale: 'en-US',
      locales: ['en-US', 'de'],
      loadTranslations: nodeLoader,
    });

    const seen = await withGT('de', async () => {
      await GtInternalRuntimeTranslateString('Hello');
      return {
        jsx: await GtInternalRuntimeTranslateJsx('Hello'),
        gt: (await getGT())('Hello'),
      };
    });

    expect(seen).toEqual({ jsx: 'Hallo von gt-node', gt: 'Hallo von gt-node' });
    expect(nodeLoader).toHaveBeenCalledWith('de');
    expect(otherLoader).not.toHaveBeenCalled();
  });

  it('keeps gtFallback() and mFallback() on the config a callback started with', () => {
    resetGTGlobals();
    // 3 is "few" in Arabic plural rules and "other" in English.
    const initializeWithAlias = (code: string) =>
      initializeGT({
        defaultLocale: 'en-US',
        locales: ['en-US', 'xx'],
        customMapping: { xx: { code } },
      });
    const message = '{count, plural, few {few} other {other}}';
    const options = { $locale: 'xx', count: 3 };
    initializeWithAlias('en');

    const seen = withGT('xx', () => {
      initializeWithAlias('ar');
      return [gtFallback(message, options), mFallback(message, options)];
    });

    expect(seen).toEqual(['other', 'other']);
    expect(gtFallback(message, options)).toBe('few');
  });

  it("formats another integration's messages with its own locale aliases inside withGT", () => {
    resetGTGlobals();
    // 3 is "few" in Arabic plural rules and "other" in English.
    setI18nConfig(
      new I18nConfig({
        defaultLocale: 'en-US',
        locales: ['en-US', 'xx'],
        customMapping: { xx: { code: 'ar' } },
      })
    );
    initializeGT({
      defaultLocale: 'en-US',
      locales: ['en-US', 'xx'],
      customMapping: { xx: { code: 'en' } },
    });
    const message = '{count, plural, few {few} other {other}}';
    // react-core interpolates the host's messages without passing a config.
    const format = () =>
      interpolateMessage({
        source: message,
        target: message,
        options: { $locale: 'xx', $format: 'ICU', count: 3 },
      });

    expect(format()).toBe('few');
    expect(withGT('xx', format)).toBe('few');
  });

  it("builds another integration's cache for that integration's config inside withGT", () => {
    resetGTGlobals();
    initializeGT({ defaultLocale: 'fr', locales: ['fr', 'en-US'] });

    const cache = withGT('fr', () => {
      setI18nConfig(
        new I18nConfig({ defaultLocale: 'en-US', locales: ['en-US', 'de'] })
      );
      return new I18nCache({ dictionary: { greeting: 'Hello' } });
    });

    expect(cache.lookupDictionary('en-US', 'greeting')).toEqual({
      entry: 'Hello',
      options: {},
    });
    expect(cache.lookupDictionary('fr', 'greeting')).toBeUndefined();
  });

  it('shares its state with another copy of gt-node', async () => {
    resetGTGlobals();
    initializeOtherIntegration();
    initializeGT({
      defaultLocale: 'en-US',
      locales: ['en-US', 'fr'],
      loadTranslations: helloInFrench,
    });
    vi.resetModules();
    const copy = await import('../withGT');

    await expect(copy.withGT('fr', () => tx('Hello'))).resolves.toBe('Bonjour');
  });

  it('replaces its state when another copy of gt-node initializes again', async () => {
    vi.resetModules();
    const copy = await import('../initializeGT');
    copy.initializeGT({ defaultLocale: 'en-US', locales: ['en-US', 'de'] });

    expect(getLocales()).toEqual(['en-US', 'de']);
    expect(withGT('de', () => getLocales())).toEqual(['en-US', 'de']);
  });
});
