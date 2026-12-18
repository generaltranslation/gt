import { defineComponent, h, nextTick, ref } from 'vue';
import { hashSource } from 'generaltranslation/id';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Num,
  Plural,
  createGT,
  initializeGT,
  useGT,
  useLocale,
  useLocaleDirection,
  useLocaleProperties,
  useFormatLocales,
  setLocale,
  onLocaleChange,
  getLocale,
  getGT,
  getMessages,
  msg,
  parseLocale,
} from '../index';
import type { TranslationCatalog } from '../index';
import {
  createTestGT,
  installCookieDocument,
  mount,
  textContent,
} from './testUtils';

describe('gt-vue runtime state', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('requires the source locale when initializing GT', () => {
    for (const options of [undefined, {}]) {
      expect(() => initializeGT(options as never)).toThrow(
        'The config has no defaultLocale'
      );
    }
  });

  it('rejects failed locale changes, preserves the locale, and retries', async () => {
    const cookieDocument = installCookieDocument(
      'generaltranslation.locale=en'
    );
    const error = new Error('catalog unavailable');
    const loadTranslations = vi.fn(async () => {
      throw error;
    });
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const plugin = createTestGT({ defaultLocale: 'en', loadTranslations });

    await expect(plugin.setLocale('fr')).rejects.toBe(error);
    expect(plugin.getLocale()).toBe('en');
    expect(cookieDocument.get('generaltranslation.locale')).toBe('en');
    await expect(plugin.setLocale('fr')).rejects.toBe(error);

    expect(loadTranslations).toHaveBeenCalledTimes(2);
    expect(consoleError).toHaveBeenCalledTimes(2);
    expect(String(consoleError.mock.calls[0]?.[0])).toContain(
      'Translations could not be loaded for "fr"'
    );
  });

  it('keeps the previous locale when the latest request rejects', async () => {
    const pending = new Map<
      string,
      {
        reject(error: unknown): void;
        resolve(catalog: TranslationCatalog): void;
      }
    >();
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const plugin = createTestGT({
      defaultLocale: 'en',
      loadTranslations: (locale) =>
        new Promise((resolve, reject) =>
          pending.set(locale, { reject, resolve })
        ),
    });

    const french = plugin.setLocale('fr');
    const chinese = plugin.setLocale('zh');
    await vi.waitFor(() => expect(pending.size).toBe(2), { interval: 1 });

    pending.get('zh')?.reject(new Error('zh failed'));
    await expect(chinese).rejects.toThrow('zh failed');
    pending.get('fr')?.resolve({});
    await expect(french).resolves.toBeUndefined();

    expect(plugin.getLocale()).toBe('en');
    expect(consoleError).toHaveBeenCalledTimes(1);
  });

  it('uses a browser cookie before the default locale and persists it', () => {
    const cookieDocument = installCookieDocument(
      'generaltranslation.locale=fr'
    );

    const firstPlugin = createTestGT({ defaultLocale: 'en' });
    expect(firstPlugin.getLocale()).toBe('fr');

    cookieDocument.cookie = 'generaltranslation.locale=es;path=/';
    const secondPlugin = createTestGT({ defaultLocale: 'en' });
    expect(secondPlugin.getLocale()).toBe('es');
  });

  it.each(['first', 'second'])(
    'keeps the live browser owner when the %s app unmounts first',
    async (removed) => {
      const cookies = installCookieDocument();
      const Root = defineComponent({
        setup() {
          const locale = useLocale();
          return () => locale.value;
        },
      });
      const first = createTestGT({ defaultLocale: 'en' });
      const a = mount(Root, first);
      const second = createGT({ locale: 'de', translations: { de: {} } });
      expect(getLocale()).toBe('en');
      expect(cookies.documentElement.lang).toBe('en');
      const b = mount(Root, second);
      const listener = vi.fn();
      const stop = onLocaleChange(listener);
      await first.setLocale('fr');
      await nextTick();

      expect(textContent(a.root)).toBe('fr');
      expect(textContent(b.root)).toBe('de');
      expect(getLocale()).toBe('de');
      expect(cookies.get('generaltranslation.locale')).toBe('de');
      expect(cookies.documentElement.lang).toBe('de');

      const [leaving, remaining] = removed === 'first' ? [a, b] : [b, a];
      leaving.app.unmount();
      const expected = removed === 'first' ? 'de' : 'fr';
      expect(getLocale()).toBe(expected);
      expect(cookies.get('generaltranslation.locale')).toBe(expected);
      expect(cookies.documentElement.lang).toBe(expected);
      await setLocale('es');
      expect(textContent(remaining.root)).toBe('es');
      remaining.app.unmount();
      expect(getLocale).toThrow('The GT Vue plugin is not installed');
      await second.setLocale('zh');
      stop();
      expect(cookies.documentElement.lang).toBe('es');
      expect(listener.mock.calls).toEqual([['es']]);
    }
  );

  it('persists the default locale when the browser has no locale cookie', () => {
    const cookieDocument = installCookieDocument();

    const plugin = createTestGT({ defaultLocale: 'en' });

    expect(plugin.getLocale()).toBe('en');
    expect(cookieDocument.get('generaltranslation.locale')).toBe('en');
  });

  it('falls back instead of retaining client state when the cookie is removed', async () => {
    const cookieDocument = installCookieDocument(
      'generaltranslation.locale=fr'
    );
    const plugin = createTestGT({ defaultLocale: 'en' });

    expect(plugin.getLocale()).toBe('fr');
    cookieDocument.delete('generaltranslation.locale');
    expect(plugin.getLocale()).toBe('en');

    await plugin.setLocale('de');
    expect(plugin.getLocale()).toBe('de');
    cookieDocument.delete('generaltranslation.locale');
    expect(plugin.getLocale()).toBe('en');
  });

  it('keeps the selected locale when the browser ignores cookie writes', async () => {
    const cookies = installCookieDocument();
    vi.spyOn(cookies, 'cookie', 'set').mockImplementation(() => {});
    const plugin = createTestGT({ defaultLocale: 'en' });
    await plugin.setLocale('fr');
    expect(plugin.getLocale()).toBe('fr');
    expect(cookies.documentElement.lang).toBe('fr');
  });

  it('uses an explicit hydration locale before a stale browser cookie', () => {
    const cookieDocument = installCookieDocument(
      'generaltranslation.locale=fr'
    );

    const plugin = createTestGT({ defaultLocale: 'en', locale: 'de' });

    expect(plugin.getLocale()).toBe('de');
    expect(cookieDocument.get('generaltranslation.locale')).toBe('de');
  });

  it('supports a custom locale cookie name', async () => {
    const cookieDocument = installCookieDocument(
      'generaltranslation.locale=fr; custom-locale=es'
    );
    const plugin = createTestGT({
      defaultLocale: 'en',
      localeCookieName: 'custom-locale',
    });

    expect(plugin.getLocale()).toBe('es');
    await plugin.setLocale('de');

    expect(cookieDocument.get('custom-locale')).toBe('de');
    expect(cookieDocument.get('generaltranslation.locale')).toBe('fr');
  });

  it('writes a loaded locale to the cookie and rerenders consumers', async () => {
    const cookieDocument = installCookieDocument(
      'generaltranslation.locale=en'
    );
    let resolveCatalog!: (catalog: TranslationCatalog) => void;
    const loadTranslations = vi.fn(
      () =>
        new Promise<TranslationCatalog>((resolve) => {
          resolveCatalog = resolve;
        })
    );
    const plugin = createTestGT({ defaultLocale: 'en', loadTranslations });
    const Root = defineComponent({
      setup() {
        const locale = useLocale();
        return () => h('p', locale.value);
      },
    });
    const mounted = mount(Root, plugin);
    cookieDocument.writes.length = 0;

    const switching = plugin.setLocale('fr');
    await vi.waitFor(() => expect(loadTranslations).toHaveBeenCalledOnce(), {
      interval: 1,
    });

    expect(plugin.getLocale()).toBe('en');
    expect(textContent(mounted.root)).toBe('en');
    expect(cookieDocument.writes).toEqual([]);

    resolveCatalog({});
    await switching;
    await nextTick();

    expect(plugin.getLocale()).toBe('fr');
    expect(textContent(mounted.root)).toBe('fr');
    expect(cookieDocument.writes).toEqual([
      'generaltranslation.locale=fr;path=/',
    ]);
    mounted.app.unmount();
  });

  it('reactively formats custom aliases while preserving loader and cookie values', async () => {
    const cookieDocument = installCookieDocument();
    const loadTranslations = vi.fn(async () => ({}));
    const plugin = createTestGT({
      customMapping: {
        pirate: { code: 'fr-FR' },
        source: { code: 'en-US' },
      },
      defaultLocale: 'source',
      loadTranslations,
    });
    const Root = defineComponent({
      setup() {
        const locale = useLocale();
        const pluralSlots = {
          one: () => 'one',
          default: () => 'other',
        };
        return () =>
          h('p', [
            `${locale.value}|`,
            h(Num, { value: 1234.5 }),
            '|',
            h(Plural, { n: 0 }, pluralSlots),
          ]);
      },
    });
    const mounted = mount(Root, plugin);

    expect(textContent(mounted.root)).toBe(
      `source|${new Intl.NumberFormat('en-US').format(1234.5)}|other`
    );
    expect(cookieDocument.get('generaltranslation.locale')).toBe('source');

    await plugin.setLocale('pirate');
    await nextTick();

    expect(textContent(mounted.root)).toBe(
      `pirate|${new Intl.NumberFormat('fr-FR').format(1234.5)}|one`
    );
    expect(loadTranslations).toHaveBeenCalledOnce();
    expect(loadTranslations).toHaveBeenCalledWith('pirate');
    expect(cookieDocument.get('generaltranslation.locale')).toBe('pirate');
    mounted.app.unmount();
  });

  it('keeps the cookie aligned with the latest concurrent locale request', async () => {
    const cookieDocument = installCookieDocument(
      'generaltranslation.locale=en'
    );
    const pending = new Map<string, (catalog: TranslationCatalog) => void>();
    const plugin = createTestGT({
      defaultLocale: 'en',
      loadTranslations: (locale) =>
        new Promise((resolve) => pending.set(locale, resolve)),
    });

    const french = plugin.setLocale('fr');
    const chinese = plugin.setLocale('zh');
    await vi.waitFor(() => expect(pending.size).toBe(2), { interval: 1 });

    pending.get('zh')?.({});
    await chinese;
    expect(cookieDocument.get('generaltranslation.locale')).toBe('zh');

    pending.get('fr')?.({});
    await french;
    expect(plugin.getLocale()).toBe('zh');
    expect(cookieDocument.get('generaltranslation.locale')).toBe('zh');
  });

  it.each(['en', 'de'])(
    'commits an external cookie change from %s once',
    async (initial) => {
      const cookieDocument = installCookieDocument(
        `generaltranslation.locale=${initial}`
      );
      const plugin = createTestGT({ defaultLocale: 'en' });
      const Root = defineComponent({
        setup() {
          const locale = useLocale();
          return () => h('p', locale.value);
        },
      });
      const mounted = mount(Root, plugin);

      const listener = vi.fn();
      const stop = onLocaleChange(listener);
      cookieDocument.cookie = 'generaltranslation.locale=fr;path=/';

      expect(plugin.getLocale()).toBe('fr');
      expect(textContent(mounted.root)).toBe(initial);

      await plugin.setLocale('fr');
      await nextTick();
      expect(textContent(mounted.root)).toBe('fr');
      expect(listener.mock.calls).toEqual([['fr']]);
      await plugin.setLocale('fr');
      cookieDocument.cookie = 'generaltranslation.locale=es;path=/';
      await plugin.setLocale('fr');
      stop();
      expect(listener.mock.calls).toEqual([['fr']]);
      mounted.app.unmount();
    }
  );

  it('keeps useLocale and translations aligned on unrelated rerenders', async () => {
    const cookieDocument = installCookieDocument(
      'generaltranslation.locale=en'
    );
    const source = 'Hello';
    const plugin = createTestGT({
      defaultLocale: 'en',
      loadTranslations: async (locale) =>
        locale === 'fr'
          ? {
              [hashSource({
                dataFormat: 'MESSAGE_TREE',
                source,
              })]: 'Bonjour',
            }
          : {},
    });
    await plugin.loadTranslations('fr');
    const counter = ref(0);
    const Root = defineComponent({
      setup() {
        const t = useGT();
        const locale = useLocale();
        return () => h('p', `${locale.value}|${t`Hello`}|${counter.value}`);
      },
    });
    const mounted = mount(Root, plugin);

    expect(textContent(mounted.root)).toBe('en|Hello|0');
    cookieDocument.cookie = 'generaltranslation.locale=fr;path=/';
    counter.value += 1;
    await nextTick();

    expect(textContent(mounted.root)).toBe('fr|Bonjour|1');
    mounted.app.unmount();
  });

  it('uses the explicit locale without browser globals during SSR', async () => {
    const plugin = createTestGT({
      defaultLocale: 'en',
      locale: 'fr',
      loadTranslations: async () => ({}),
    });

    expect(plugin.getLocale()).toBe('fr');
    await plugin.setLocale('de');
    expect(plugin.getLocale()).toBe('de');
  });

  it('does not rerender active consumers when another locale is preloaded', async () => {
    let renders = 0;
    const plugin = createTestGT({
      defaultLocale: 'en',
      loadTranslations: async () => ({}),
    });
    const Root = defineComponent({
      setup() {
        const t = useGT();
        const locale = useLocale();
        return () => {
          renders += 1;
          return h('p', `${locale.value}:${t`Hello`}`);
        };
      },
    });
    const mounted = mount(Root, plugin);

    expect(renders).toBe(1);
    await plugin.loadTranslations('fr');
    await nextTick();

    expect(renders).toBe(1);
    mounted.app.unmount();
  });

  it('reports a missing plugin from composition functions', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const Root = defineComponent({
      setup() {
        useGT();
        return () => null;
      },
    });

    expect(() => mount(Root)).toThrow(
      'Install the exact plugin returned by initializeGTSPA()'
    );
  });

  it('matches browser preferences, persists choices and notifies only after a successful switch', async () => {
    vi.stubGlobal('window', { navigator: { languages: ['fr-CA'] } });
    const cookies = installCookieDocument('language=unsupported');
    const hash = hashSource({ source: 'Hello', dataFormat: 'MESSAGE_TREE' });
    const plugin = createTestGT({
      defaultLocale: 'en',
      locales: ['fr', 'arabic'],
      localeCookieName: 'language',
      customMapping: { arabic: { code: 'ar' } },
      loadTranslations: async (locale) => ({
        [hash]: locale === 'fr' ? 'Bonjour' : 'مرحبا',
      }),
    });
    expect(getLocale()).toBe('fr');
    const t = await getGT();
    const m = await getMessages();
    const events: string[] = [];
    const stop = onLocaleChange((locale) => events.push(locale));
    const mounted = mount(
      defineComponent({
        setup() {
          const dir = useLocaleDirection();
          const properties = useLocaleProperties();
          const locales = useFormatLocales();
          const t = useGT();
          return () =>
            h('p', [
              dir.value,
              '|',
              properties.value.code,
              '|',
              locales.value.join(),
              '|',
              t`Hello`,
            ]);
        },
      }),
      plugin
    );
    expect(textContent(mounted.root)).toBe('ltr|fr|fr|Bonjour');
    await setLocale(['de', 'ar']);
    await nextTick();
    expect(textContent(mounted.root)).toBe('rtl|ar|ar|مرحبا');
    expect(cookies.documentElement).toEqual({ lang: 'ar', dir: 'rtl' });
    expect(cookies.get('language')).toBe('arabic');
    expect(
      parseLocale({ headers: new Headers({ cookie: cookies.cookie }) })
    ).toBe('arabic');
    expect(t`Hello`).toBe('Bonjour');
    expect(m(msg`Hello`)).toBe('Bonjour');
    await plugin.setLocale('arabic');
    stop();
    await plugin.setLocale('fr');
    expect(events).toEqual(['arabic']);
    mounted.app.unmount();
  });

  it('tells listeners once when an initial source render gains translations', async () => {
    installCookieDocument();
    const plugin = createTestGT({
      defaultLocale: 'en',
      locale: 'fr',
      loadTranslations: async () => ({}),
    });
    const listener = vi.fn();
    const stop = onLocaleChange(listener);
    const mounted = mount(defineComponent({ render: () => null }), plugin);
    await plugin.loadTranslations('fr');
    stop();
    expect(listener.mock.calls).toEqual([['fr']]);
    mounted.app.unmount();
  });

  it('never calls the loader for the source locale', async () => {
    const loadTranslations = vi.fn(async () => ({ translated: 'value' }));
    const plugin = createTestGT({ defaultLocale: 'en', loadTranslations });

    await expect(plugin.loadTranslations('en')).resolves.toEqual({});
    expect(loadTranslations).not.toHaveBeenCalled();
  });
});
