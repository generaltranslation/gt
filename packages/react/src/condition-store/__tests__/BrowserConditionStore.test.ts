import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeI18nConfig } from '@generaltranslation/react-core/pure';
import { defaultResetLocaleCookieName } from '@generaltranslation/web/request';
import type { ConfiguredLocale } from 'gt-i18n/internal';
import { setLocale } from 'gt-i18n';
import { BrowserConditionStore } from '../BrowserConditionStore';
import { createOrUpdateBrowserConditionStore } from '../createBrowserConditionStore';

const cookieValues = vi.hoisted(() => new Map<string, string>());

// As a caller that has matched the locale hands it over.
const configured = (locale: string) => locale as ConfiguredLocale;

vi.mock('../cookies', () => ({
  getCookieValue: ({ cookieName }: { cookieName: string }) =>
    cookieValues.get(cookieName),
  setCookieValue: ({
    cookieName,
    value,
  }: {
    cookieName: string;
    value: string;
  }) => cookieValues.set(cookieName, value),
}));

function configure() {
  return initializeI18nConfig({
    defaultLocale: 'en',
    locales: ['en', 'fr', 'es'],
  });
}

function configureAliases() {
  // Match the configured spelling retained by services-enabled withGTConfig.
  return initializeI18nConfig({
    defaultLocale: 'en-us',
    locales: ['en-us', 'en-gb'],
    customMapping: {
      'en-us': { code: 'en-US' },
      'en-gb': { code: 'en-GB' },
    },
  });
}

beforeEach(() => {
  Reflect.deleteProperty(globalThis, '__generaltranslation');
  cookieValues.clear();
  vi.stubGlobal('navigator', { languages: [] });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, '__generaltranslation');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('BrowserConditionStore', () => {
  it('persists the initial locale', () => {
    configure();
    new BrowserConditionStore({ locale: configured('fr') });

    expect(Object.fromEntries(cookieValues)).toEqual({
      'generaltranslation.locale': 'fr',
    });
  });

  it('uses I18nConfig cookie names', () => {
    initializeI18nConfig({
      defaultLocale: 'en',
      locales: ['en', 'fr', 'es'],
      localeCookieName: 'custom-locale',
    });
    const conditionStore = new BrowserConditionStore({
      locale: configured('fr'),
      _reload: vi.fn(),
    });

    expect(Object.fromEntries(cookieValues)).toEqual({
      'custom-locale': 'fr',
    });

    conditionStore.setLocale(configured('es'));
    expect(cookieValues.get('custom-locale')).toBe('es');
  });

  it('signals locale resets when users set a locale', () => {
    const config = configure();
    const conditionStore = new BrowserConditionStore({
      locale: configured('en'),
      _reload: vi.fn(),
    });
    expect(cookieValues.has(defaultResetLocaleCookieName)).toBe(false);

    conditionStore.setLocale(configured('fr'));

    expect(cookieValues.get(config.getLocaleCookieName())).toBe('fr');
    expect(cookieValues.get(defaultResetLocaleCookieName)).toBe('true');
  });

  it('keeps the locale it is given, and matches only what it reads back', () => {
    const config = configure();
    const resolveSupportedLocale = vi.spyOn(config, 'resolveSupportedLocale');
    const conditionStore = new BrowserConditionStore({
      locale: configured('fr'),
      _reload: vi.fn(),
    });

    conditionStore.setLocale(configured('es'));

    expect(cookieValues.get(config.getLocaleCookieName())).toBe('es');
    expect(resolveSupportedLocale.mock.calls).toEqual([[['es']]]);
  });

  it('continues to read the locale cookie in SPA mode', () => {
    const config = configure();
    const conditionStore = new BrowserConditionStore({
      locale: configured('en'),
    });
    cookieValues.set(config.getLocaleCookieName(), 'fr');

    expect(conditionStore.getLocale()).toBe('fr');
  });

  it('follows the cookie and a custom reader within a task', () => {
    const cookieName = configure().getLocaleCookieName();
    let custom = 'es';
    const conditionStore = new BrowserConditionStore({
      locale: configured('en'),
    });
    const withGetter = new BrowserConditionStore({
      locale: configured('en'),
      _getLocale: () => custom,
    });

    expect(conditionStore.getLocale()).toBe('en');
    cookieValues.set(cookieName, 'fr');
    expect(conditionStore.getLocale()).toBe('fr');
    expect(withGetter.getLocale()).toBe('fr');

    cookieValues.delete(cookieName);
    expect(conditionStore.getLocale()).toBe('en');
    expect(withGetter.getLocale()).toBe('es');
    custom = 'fr';
    expect(withGetter.getLocale()).toBe('fr');
    expect(conditionStore.getLocale()).toBe('en');
  });

  it('follows the navigator from one task to the next', async () => {
    const cookieName = configure().getLocaleCookieName();
    const conditionStore = new BrowserConditionStore({
      locale: configured('en'),
    });
    cookieValues.delete(cookieName);
    await Promise.resolve();

    vi.stubGlobal('navigator', { languages: ['fr-CA'] });
    expect(conditionStore.getLocale()).toBe('fr');
    vi.stubGlobal('navigator', { languages: ['es-MX'] });
    expect(conditionStore.getLocale()).toBe('fr');
    await Promise.resolve();
    expect(conditionStore.getLocale()).toBe('es');
  });

  it('reads the locale of a browser that keeps no cookie, from its first read', async () => {
    vi.resetModules();
    const fresh = await import('../BrowserConditionStore');
    const cookieName = configure().getLocaleCookieName();
    vi.stubGlobal('navigator', { languages: ['es-MX'] });
    const conditionStore = new fresh.BrowserConditionStore({
      locale: configured('fr'),
    });
    cookieValues.delete(cookieName);

    expect(conditionStore.getLocale()).toBe('es');
  });

  it('matches the locale again for another config', () => {
    const cookieName = configure().getLocaleCookieName();
    const conditionStore = new BrowserConditionStore({
      locale: configured('en'),
    });
    cookieValues.set(cookieName, 'es');
    expect(conditionStore.getLocale()).toBe('es');

    Reflect.deleteProperty(globalThis, '__generaltranslation');
    initializeI18nConfig({ defaultLocale: 'en', locales: ['en', 'fr'] });
    expect(conditionStore.getLocale()).toBe('en');
  });
});

describe('BrowserConditionStore locale aliases', () => {
  it.each(['en-GB', 'en-gb'])(
    'initializes the cookie and public locale as an alias from %s',
    (locale) => {
      const config = configureAliases();
      const store = createOrUpdateBrowserConditionStore({ locale });

      expect(cookieValues.get(config.getLocaleCookieName())).toBe('en-gb');
      expect(store.getLocale()).toBe('en-gb');
    }
  );

  it.each(['en-GB', 'en-gb'])(
    'returns the alias when an existing cookie contains %s without extra negotiation',
    (locale) => {
      const config = configureAliases();
      const store = new BrowserConditionStore({ locale: configured('en-us') });
      cookieValues.set(config.getLocaleCookieName(), locale);
      const determineLocale = vi.spyOn(config, 'determineLocale');

      expect(store.getLocale()).toBe('en-gb');
      expect(determineLocale).toHaveBeenCalledTimes(1);
    }
  );

  it('persists and reloads with the alias when switching locales', async () => {
    const config = configureAliases();
    const reload = vi.fn();
    createOrUpdateBrowserConditionStore({
      locale: 'en-US',
      _reload: reload,
    });

    await setLocale('en-GB');

    expect(cookieValues.get(config.getLocaleCookieName())).toBe('en-gb');
    expect(reload).toHaveBeenCalledWith(
      expect.objectContaining({ locale: 'en-gb' })
    );
  });

  it('uses aliases for server-provided updates and the default fallback', () => {
    const config = configureAliases();
    const store = createOrUpdateBrowserConditionStore({ locale: 'en-gb' });

    expect(store.getLocale()).toBe('en-gb');
    createOrUpdateBrowserConditionStore({ locale: 'en-US' });
    expect(cookieValues.get(config.getLocaleCookieName())).toBe('en-us');
    expect(store.getLocale()).toBe('en-us');

    cookieValues.delete(config.getLocaleCookieName());
    createOrUpdateBrowserConditionStore({ locale: 'de-DE' });
    expect(cookieValues.get(config.getLocaleCookieName())).toBe('en-us');
    expect(store.getLocale()).toBe('en-us');
  });

  it('keeps canonical identifiers when no alias is configured', () => {
    const config = initializeI18nConfig({
      defaultLocale: 'en-US',
      locales: ['en-US', 'en-GB'],
    });
    const store = createOrUpdateBrowserConditionStore({ locale: 'en-gb' });

    expect(cookieValues.get(config.getLocaleCookieName())).toBe('en-GB');
    expect(store.getLocale()).toBe('en-GB');
  });
});
