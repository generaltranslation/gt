import { describe, expect, it, beforeEach, vi } from 'vitest';
import { getLocale, getLocales } from 'gt-i18n';
import { getRequestLocale } from '../../helpers/getRequestLocale';
import { initializeGT } from '../initializeGT';
import { withGT } from '../withGT';
import {
  I18nConfig,
  createConditionStoreSingleton,
  setI18nConfig,
  tx,
} from 'gt-i18n/internal';
import type { ReadonlyConditionStoreInterface } from 'gt-i18n/internal/types';
import { hashSource } from 'generaltranslation/id';

type TestGlobal = typeof globalThis & {
  __generaltranslation?: unknown;
};

function resetGTGlobals() {
  Reflect.deleteProperty(globalThis as TestGlobal, '__generaltranslation');
}

// Sets up the global slots the way another integration, such as gt-next, does.
function initializeOtherIntegration() {
  setI18nConfig(
    new I18nConfig({ defaultLocale: 'en-US', locales: ['en-US', 'de'] })
  );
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

  it('reads its own config outside withGT when no other integration sets one', () => {
    expect(getLocales()).toEqual(['en-US', 'fr', 'es']);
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
      expect(getRequestLocale({ headers: { 'accept-language': 'fr' } })).toBe(
        'fr'
      );
      expect(getLocale()).toBe('de');
      expect(getLocales()).toEqual(['en-US', 'de']);
    }
  );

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
