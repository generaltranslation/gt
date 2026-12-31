import { hashSource } from 'generaltranslation/id';
import { defineComponent, h } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Currency,
  DateTime,
  Num,
  Plural,
  T,
  createGT,
  getLocale,
  msg,
  useGT,
  useSetLocale,
} from '../index';
import { initializeGTSPA, t, m } from '../spa';
import type { TranslationCatalog } from '../types';
import {
  createTestGT,
  resetI18nSingletons,
  installCookieDocument,
  mount,
  renderWithPlugin,
  stripFragmentMarkers,
  type TestCookieDocument,
} from './testUtils';

describe('gt-vue SPA runtime', () => {
  afterEach(() => {
    resetI18nSingletons();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('preloads the cookie locale and shares one runtime with t and app.use', async () => {
    const browser = installBrowser('generaltranslation.locale=fr');
    const source = 'Documentation';
    const context = 'primary navigation';
    const hash = hashSource({ source, context, dataFormat: 'MESSAGE_TREE' });
    const loadTranslations = vi.fn(async () => ({
      [hash]: 'Documentation FR',
    }));

    const plugin = await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['fr', 'de', 'es'],
      loadTranslations,
    });

    expect(plugin.getLocale()).toBe('fr');
    expect(t({ context })`Documentation`).toBe('Documentation FR');
    expect(m(msg({ context })`Documentation`)).toBe('Documentation FR');

    const Root = defineComponent({
      setup() {
        const t = useGT();
        return () => h('p', t({ context })`Documentation`);
      },
    });
    const html = await renderWithPlugin(Root, plugin);

    expect(html).toContain('Documentation FR');
    expect(loadTranslations).toHaveBeenCalledOnce();
    expect(loadTranslations).toHaveBeenCalledWith('fr');
    expect(browser.cookies.get('generaltranslation.locale')).toBe('fr');
  });

  it('restores an installed SPA and stops reloading after it unmounts', async () => {
    const { cookies, reload } = installBrowser();
    const plugin = await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['fr'],
    });
    const Root = defineComponent({ render: () => null });
    const spa = mount(Root, plugin);
    const other = mount(
      Root,
      createGT({ locale: 'fr', translations: { fr: {} } })
    );
    expect(getLocale()).toBe('fr');
    other.app.unmount();
    expect(getLocale()).toBe('en');
    expect(cookies.get('generaltranslation.locale')).toBe('en');
    spa.app.unmount();
    await plugin.setLocale('fr');
    expect(reload).not.toHaveBeenCalled();
  });

  it('uses an explicit locale before a stale cookie and persists it', async () => {
    const browser = installBrowser('generaltranslation.locale=fr');
    const loadTranslations = vi.fn(async () => ({}));

    const plugin = await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['fr', 'de', 'es'],
      loadTranslations,
      locale: 'de',
    });

    expect(plugin.getLocale()).toBe('de');
    expect(loadTranslations).toHaveBeenCalledWith('de');
    expect(browser.cookies.get('generaltranslation.locale')).toBe('de');
  });

  it('normalizes configured locales case-insensitively', async () => {
    const browser = installBrowser('generaltranslation.locale=FR-ca');
    const loadTranslations = vi.fn(async () => ({}));

    const plugin = await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['fr-CA'],
      loadTranslations,
    });

    expect(plugin.getLocale()).toBe('fr-CA');
    expect(loadTranslations).toHaveBeenCalledWith('fr-CA');
    expect(browser.cookies.get('generaltranslation.locale')).toBe('fr-CA');
  });

  it.each([
    [undefined, 'en-GB'],
    ['lookup', 'fr'],
  ] as const)(
    'resolves a bare language with localeMatcher %s',
    async (localeMatcher, expected) => {
      installBrowser('generaltranslation.locale=en');

      const plugin = await initializeGTSPA({
        defaultLocale: 'fr',
        locales: ['en-GB'],
        localeMatcher,
        loadTranslations: vi.fn(async () => ({})),
      });

      expect(plugin.getLocale()).toBe(expected);
    }
  );

  it('preserves configured locale spelling for catalog file loading', async () => {
    const browser = installBrowser('generaltranslation.locale=fr');
    const loadTranslations = vi.fn(async () => ({}));

    const plugin = await initializeGTSPA({
      defaultLocale: 'EN-us',
      locales: ['FR-fr'],
      loadTranslations,
    });

    expect(plugin.getLocale()).toBe('FR-fr');
    expect(loadTranslations).toHaveBeenCalledWith('FR-fr');
    expect(browser.cookies.get('generaltranslation.locale')).toBe('FR-fr');
  });

  it('keeps a noncanonical default locale on the source catalog', async () => {
    const browser = installBrowser();
    const loadTranslations = vi.fn(async () => ({}));

    const plugin = await initializeGTSPA({
      defaultLocale: 'EN-us',
      locales: ['FR-ca'],
      loadTranslations,
    });

    expect(plugin.getLocale()).toBe('EN-us');
    expect(loadTranslations).not.toHaveBeenCalled();
    expect(browser.cookies.get('generaltranslation.locale')).toBe('EN-us');
  });

  it('maps canonical locale cookies back to configured custom aliases', async () => {
    const browser = installBrowser('generaltranslation.locale=fr');
    const loadTranslations = vi.fn(async () => ({}));

    const plugin = await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['pirate'],
      customMapping: { pirate: { code: 'fr' } },
      loadTranslations,
    });

    expect(plugin.getLocale()).toBe('pirate');
    expect(loadTranslations).toHaveBeenCalledWith('pirate');
    expect(browser.cookies.get('generaltranslation.locale')).toBe('pirate');
  });

  it('prefers the alias whose mapped code matches the cookie exactly', async () => {
    installBrowser('generaltranslation.locale=en-GB');

    const plugin = await initializeGTSPA({
      defaultLocale: 'fr',
      locales: ['brand', 'canonical'],
      customMapping: { brand: { code: 'en-gb' }, canonical: { code: 'en-GB' } },
      loadTranslations: vi.fn(async () => ({})),
    });

    expect(plugin.getLocale()).toBe('canonical');
  });

  it('uses a custom alias canonical locale for standalone and rich formatting', async () => {
    installBrowser('generaltranslation.locale=pirate');
    const date = new Date('2024-01-02T00:00:00.000Z');
    const dateOptions = {
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
      year: 'numeric',
    } as const;
    const renderFormatters = () => [
      h(Num, { value: 1234.5 }),
      '|',
      h(Currency, { currency: 'EUR', value: 1234.5 }),
      '|',
      h(DateTime, { options: dateOptions, value: date }),
    ];
    const expectedFormatters = [
      new Intl.NumberFormat('fr-FR').format(1234.5),
      new Intl.NumberFormat('fr-FR', {
        currency: 'EUR',
        style: 'currency',
      }).format(1234.5),
      new Intl.DateTimeFormat('fr-FR', dateOptions).format(date),
    ].join('|');
    const plugin = await initializeGTSPA({
      defaultLocale: 'en-US',
      locales: ['pirate'],
      customMapping: { pirate: { code: 'fr-FR' } },
      loadTranslations: async () => ({
        formatters: [
          { i: 1, v: 'n' },
          '|',
          { i: 2, v: 'c' },
          '|',
          { i: 3, v: 'd' },
        ],
        plural: {
          t: 'Plural',
          i: 1,
          d: { b: { one: 'un', other: 'autres' }, t: 'p' },
        },
      }),
    });
    const Root = defineComponent({
      setup() {
        const pluralSlots = {
          one: () => 'one',
          default: () => 'other',
        };
        return () =>
          h('div', [
            ...renderFormatters(),
            '|',
            h(Plural, { n: 0 }, pluralSlots),
            '|',
            h(T, { _hash: 'formatters' }, { default: renderFormatters }),
            '|',
            h(
              T,
              { _hash: 'plural' },
              { default: () => h(Plural, { n: 0 }, pluralSlots) }
            ),
          ]);
      },
    });

    const html = stripFragmentMarkers(await renderWithPlugin(Root, plugin));

    expect(html).toBe(
      `<div>${expectedFormatters}|one|${expectedFormatters}|un</div>`
    );
  });

  it.each([
    {
      cookieLocale: 'fr-CA',
      configuredLocale: 'fr',
      resolvedLocale: 'fr',
    },
    {
      cookieLocale: 'fr',
      configuredLocale: 'fr-FR',
      resolvedLocale: 'fr-FR',
    },
  ])(
    'resolves $cookieLocale to configured locale $configuredLocale',
    async ({ cookieLocale, configuredLocale, resolvedLocale }) => {
      const browser = installBrowser(
        `generaltranslation.locale=${cookieLocale}`
      );
      const loadTranslations = vi.fn(async () => ({}));

      const plugin = await initializeGTSPA({
        defaultLocale: 'en',
        locales: [configuredLocale],
        loadTranslations,
      });

      expect(plugin.getLocale()).toBe(resolvedLocale);
      expect(loadTranslations).toHaveBeenCalledWith(resolvedLocale);
      expect(browser.cookies.get('generaltranslation.locale')).toBe(
        resolvedLocale
      );
    }
  );

  it('replaces an unsupported cookie locale with the configured default', async () => {
    const browser = installBrowser('generaltranslation.locale=es');
    const loadTranslations = vi.fn(async () => ({}));

    const plugin = await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['fr'],
      loadTranslations,
    });

    expect(plugin.getLocale()).toBe('en');
    expect(browser.cookies.get('generaltranslation.locale')).toBe('en');
    expect(loadTranslations).not.toHaveBeenCalled();
  });

  it('falls back before persisting an unsupported locale change', async () => {
    const browser = installBrowser('generaltranslation.locale=fr');
    const plugin = await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['fr'],
      loadTranslations: async () => ({}),
    });

    await plugin.setLocale('es');

    expect(plugin.getLocale()).toBe('fr');
    expect(browser.cookies.get('generaltranslation.locale')).toBe('en');
    expect(browser.reload).toHaveBeenCalledOnce();
  });

  it('normalizes public preloads before caching or calling the loader', async () => {
    installBrowser();
    const loadTranslations = vi.fn(async () => ({}));
    const plugin = await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['FR-ca', 'pirate'],
      customMapping: { pirate: { code: 'fr' } },
      loadTranslations,
    });

    await plugin.loadTranslations('fr-CA');
    await plugin.loadTranslations('FR');
    await plugin.loadTranslations('pirate');
    await plugin.loadTranslations('unsupported');

    expect(loadTranslations.mock.calls).toEqual([['FR-ca'], ['pirate']]);
  });

  it('only supports the source locale when locales are omitted', async () => {
    installBrowser('generaltranslation.locale=fr');
    const loadTranslations = vi.fn(async () => ({}));
    const plugin = await initializeGTSPA({
      defaultLocale: 'en',
      loadTranslations,
    });
    await plugin.loadTranslations('fr');
    expect(plugin.getLocale()).toBe('en');
    expect(loadTranslations).not.toHaveBeenCalled();
  });

  it('uses source strings without loading the default locale', async () => {
    installBrowser();
    const loadTranslations = vi.fn(async () => ({ ignored: 'Ignored' }));

    const plugin = await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['fr', 'de', 'es'],
      loadTranslations,
    });

    expect(plugin.getLocale()).toBe('en');
    expect(t`Source text`).toBe('Source text');
    expect(loadTranslations).not.toHaveBeenCalled();
  });

  it('reports t calls made before initialization completes', async () => {
    installBrowser();

    expect(() => t`Too early`).toThrow(
      't() ran before the GT Vue SPA runtime finished initializing'
    );

    let resolveCatalog!: (catalog: TranslationCatalog) => void;
    const initialization = initializeGTSPA({
      defaultLocale: 'en',
      locales: ['fr', 'de', 'es'],
      locale: 'fr',
      loadTranslations: () =>
        new Promise((resolve) => {
          resolveCatalog = resolve;
        }),
    });
    await vi.waitFor(() => expect(resolveCatalog).toBeTypeOf('function'), {
      interval: 1,
    });

    expect(() => t`Still too early`).toThrow(
      't() ran before the GT Vue SPA runtime finished initializing'
    );

    resolveCatalog({});
    await initialization;
  });

  it('pins the active locale while its initial catalog is loading', async () => {
    const browser = installBrowser('generaltranslation.locale=fr');
    const source = 'Welcome';
    let resolveCatalog!: (catalog: TranslationCatalog) => void;
    const initialization = initializeGTSPA({
      defaultLocale: 'en',
      locales: ['fr', 'de', 'es'],
      loadTranslations: () =>
        new Promise((resolve) => {
          resolveCatalog = resolve;
        }),
    });
    await vi.waitFor(() => expect(resolveCatalog).toBeTypeOf('function'), {
      interval: 1,
    });

    browser.cookies.cookie = 'generaltranslation.locale=de';
    resolveCatalog({
      [hashSource({ source, dataFormat: 'MESSAGE_TREE' })]: 'Bienvenue',
    });
    const plugin = await initialization;

    expect(plugin.getLocale()).toBe('fr');
    expect(t`Welcome`).toBe('Bienvenue');
    expect(browser.cookies.get('generaltranslation.locale')).toBe('de');
  });

  it('rejects SPA initialization and t in server environments', async () => {
    await expect(initializeGTSPA({ defaultLocale: 'en' })).rejects.toThrow(
      'initializeGTSPA() cannot run in a server-rendered environment'
    );
    expect(() => t`Server message`).toThrow(
      't() cannot run in a server-rendered environment'
    );
  });

  it('shares concurrent initialization and returns the same plugin later', async () => {
    installBrowser('generaltranslation.locale=fr');
    let resolveCatalog!: (catalog: TranslationCatalog) => void;
    const loadTranslations = vi.fn(
      () =>
        new Promise<TranslationCatalog>((resolve) => {
          resolveCatalog = resolve;
        })
    );

    const first = initializeGTSPA({
      defaultLocale: 'en',
      locales: ['fr'],
      loadTranslations,
    });
    const second = initializeGTSPA({
      defaultLocale: 'en',
      locales: ['fr'],
      loadTranslations,
    });
    await vi.waitFor(() => expect(loadTranslations).toHaveBeenCalledOnce(), {
      interval: 1,
    });

    resolveCatalog({});
    const [firstPlugin, secondPlugin] = await Promise.all([first, second]);
    const laterPlugin = await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['fr', 'de', 'es'],
      loadTranslations: vi.fn(async () => ({})),
    });

    expect(secondPlugin).toBe(firstPlugin);
    expect(laterPlugin).toBe(firstPlugin);
    expect(loadTranslations).toHaveBeenCalledOnce();
  });

  it('keeps the previous browser locale and plugin until a retry succeeds', async () => {
    const { cookies } = installBrowser('generaltranslation.locale=fr');
    const options = { defaultLocale: 'en', locales: ['fr', 'ar'] };
    createTestGT(options);
    cookies.writes.length = 0;
    const error = new Error('catalog failed');
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    await expect(
      initializeGTSPA({
        ...options,
        locale: 'ar',
        loadTranslations: async () => Promise.reject(error),
      })
    ).rejects.toBe(error);
    expect(cookies.writes).toEqual([]);
    expect(cookies.documentElement).toEqual({ lang: 'fr', dir: 'ltr' });
    expect(getLocale()).toBe('fr');
    expect(() => t`Unavailable`).toThrow(
      't() ran before the GT Vue SPA runtime finished initializing'
    );

    const plugin = await initializeGTSPA({
      ...options,
      locale: 'ar',
      loadTranslations: async () => ({}),
    });

    expect(plugin.getLocale()).toBe('ar');
    expect(getLocale()).toBe('ar');
    expect(cookies.get('generaltranslation.locale')).toBe('ar');
    expect(cookies.documentElement).toEqual({ lang: 'ar', dir: 'rtl' });
    expect(consoleError).toHaveBeenCalledOnce();
  });

  it('writes a new locale and reloads without preloading its catalog', async () => {
    const browser = installBrowser();
    const source = 'Welcome';
    const frenchHash = hashSource({ source, dataFormat: 'MESSAGE_TREE' });
    const loadTranslations = vi.fn(async () => ({
      [frenchHash]: 'Bienvenue',
    }));
    const plugin = await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['fr', 'de', 'es'],
      loadTranslations,
    });
    let setLocale!: (locale: string) => Promise<void>;
    const Root = defineComponent({
      setup() {
        setLocale = useSetLocale();
        return () => h('p', t`Welcome`);
      },
    });
    await renderWithPlugin(Root, plugin);

    await setLocale('fr');

    expect(browser.cookies.get('generaltranslation.locale')).toBe('fr');
    expect(browser.reload).toHaveBeenCalledOnce();
    expect(loadTranslations).not.toHaveBeenCalled();
    expect(plugin.getLocale()).toBe('en');
    expect(t`Welcome`).toBe(source);
  });

  it('supports a custom locale cookie for initial and changed locales', async () => {
    const browser = installBrowser(
      'generaltranslation.locale=fr; custom-locale=es'
    );
    const plugin = await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['fr', 'de', 'es'],
      localeCookieName: 'custom-locale',
      loadTranslations: async () => ({}),
    });

    expect(plugin.getLocale()).toBe('es');
    await plugin.setLocale('de');

    expect(browser.cookies.get('custom-locale')).toBe('de');
    expect(browser.cookies.get('generaltranslation.locale')).toBe('fr');
    expect(browser.reload).toHaveBeenCalledOnce();
  });

  it('leaves ordinary createGT locale changes reactive and reload-free', async () => {
    const browser = installBrowser();
    const loadTranslations = vi.fn(async () => ({}));
    const plugin = createTestGT({ defaultLocale: 'en', loadTranslations });

    await plugin.setLocale('fr');

    expect(plugin.getLocale()).toBe('fr');
    expect(loadTranslations).toHaveBeenCalledWith('fr');
    expect(browser.reload).not.toHaveBeenCalled();
  });
});

function installBrowser(cookieHeader = ''): {
  cookies: TestCookieDocument;
  reload: ReturnType<typeof vi.fn>;
} {
  const cookies = installCookieDocument(cookieHeader);
  const reload = vi.fn();
  vi.stubGlobal('window', { location: { reload } });
  return { cookies, reload };
}
