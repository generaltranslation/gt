import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Content } from '@generaltranslation/format';
import { hashSource } from 'generaltranslation/id';
import {
  getLocale,
  initializeGT,
  msg,
  onLocaleChange,
  setLocale,
} from '../src';
import { initializeGTSPA, t, m } from '../src/spa';
import Strings from './fixtures/Strings.svelte';
import Harness from './fixtures/Harness.svelte';
import LocaleButtons from './fixtures/LocaleButtons.svelte';
import MountLocale from './fixtures/MountLocale.svelte';
import { hashOf, setupGT } from './helpers';

const greetingHash = hashOf('Greeting.svelte');

const greeting = (hello: string, dear: string): Content => [
  `${hello} `,
  { t: 'b', i: 1, c: [`${dear} `, { i: 2, v: 'v' }] },
];
const catalog: Record<string, Record<string, Content>> = {
  fr: { [greetingHash]: greeting('Bonjour', 'cher') },
  de: { [greetingHash]: greeting('Hallo', 'lieber') },
};

/** A loader whose locales resolve only when released. */
function gatedLoader(gated: string[]) {
  const releases: Record<string, () => void> = {};
  const gates = Object.fromEntries(
    gated.map((locale) => [
      locale,
      new Promise<void>((resolve) => (releases[locale] = resolve)),
    ])
  );
  const load = async (locale: string) => {
    await gates[locale];
    return catalog[locale] ?? {};
  };
  const release = (locale: string) => {
    const releaseLocale = releases[locale];
    if (!releaseLocale) throw new Error(`${locale} is not gated`);
    releaseLocale();
  };
  return { load, release };
}

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  document.cookie = 'custom-locale=; Max-Age=0; path=/';
});

function mountHarness(props: Record<string, unknown>) {
  const target = document.createElement('div');
  document.body.appendChild(target);
  const component = mount(Harness, { target, props: props as never });
  cleanup = () => unmount(component);
  flushSync();
  return target;
}

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  flushSync();
};

const shown = (target: HTMLElement) => ({
  locale: target.querySelector('.locale')?.textContent,
  text: target.querySelector('.greeting')?.textContent,
});

const click = (target: HTMLElement, locale: string) =>
  target.querySelector<HTMLButtonElement>(`[data-locale="${locale}"]`)!.click();

describe('<GTProvider locale> without translations', () => {
  it('renders the default locale, then loads the locale on mount', async () => {
    const loader = gatedLoader(['fr']);
    setupGT({}, loader.load);
    const target = mountHarness({ component: LocaleButtons, locale: 'fr' });
    // Matches the server render, so hydration does not mismatch.
    expect(shown(target)).toEqual({ locale: 'en', text: 'Hello dear Ada!' });

    loader.release('fr');
    await settle();
    expect(shown(target)).toEqual({ locale: 'fr', text: 'Bonjour cher Ada' });
  });

  it.each(['fr', undefined])(
    'keeps a child onMount locale change when the provider locale is %s',
    async (locale) => {
      vi.stubGlobal('navigator', { languages: ['fr'] });
      const loadTranslations = vi.fn(async () => ({}));
      initializeGT({
        defaultLocale: 'en',
        locales: ['fr', 'es'],
        localeCookieName: 'custom-locale',
        loadTranslations,
      });
      const report = vi.fn(() => setLocale('es'));
      const target = mountHarness({
        component: MountLocale,
        locale,
        props: { report },
      });

      await report.mock.results[0]?.value;
      flushSync();
      expect(target.querySelector('p')?.textContent).toBe('es');
      expect(loadTranslations.mock.calls).toEqual([['es']]);
    }
  );

  it('lets a later locale change win over the load on mount', async () => {
    const loader = gatedLoader(['fr']);
    setupGT({}, loader.load);
    const target = mountHarness({ component: LocaleButtons, locale: 'fr' });

    click(target, 'de');
    await settle();
    loader.release('fr');
    await settle();
    expect(shown(target)).toEqual({ locale: 'de', text: 'Hallo lieber Ada' });
  });

  it('renders the default locale without loading it', () => {
    const load = vi.fn(async () => ({}));
    setupGT({}, load);
    const target = mountHarness({ component: LocaleButtons, locale: 'en' });
    expect(shown(target)).toEqual({ locale: 'en', text: 'Hello dear Ada!' });
    expect(load).not.toHaveBeenCalled();
  });
});

describe('browser locale', () => {
  it('detects navigator languages after mount and persists only successful switches', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubGlobal('navigator', { languages: ['fr-FR'] });
    initializeGT({
      defaultLocale: 'en',
      locales: ['fr', 'de', 'ar'],
      localeCookieName: 'custom-locale',
      loadTranslations: async (locale) => {
        if (locale === 'de') throw new Error('offline');
        return catalog[locale] ?? {};
      },
    });
    const listener = vi.fn((locale: string) => [
      locale,
      getLocale(),
      document.documentElement.dir,
    ]);
    const stop = onLocaleChange(listener);
    try {
      const target = mountHarness({ component: LocaleButtons });
      await vi.waitFor(() => expect(shown(target).locale).toBe('fr'));
      await expect(setLocale('de')).rejects.toThrow('offline');
      expect(getLocale()).toBe('fr');
      expect(document.cookie).toContain('custom-locale=fr');
      expect(shown(target).text).toBe('Bonjour cher Ada');
      await setLocale('ar');
      await setLocale('ar');
      expect(document.cookie).toContain('custom-locale=ar');
      expect(document.documentElement.lang).toBe('ar');
      expect(listener.mock.results.map((result) => result.value)).toEqual([
        ['fr', 'fr', 'ltr'],
        ['ar', 'ar', 'rtl'],
      ]);
    } finally {
      stop();
    }
    await setLocale('en');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('ignores a pending SPA startup after reinitialization', async () => {
    const loader = gatedLoader(['fr']);
    const config = {
      defaultLocale: 'en',
      locales: ['fr', 'de'],
      loadTranslations: loader.load,
    };
    const pending = initializeGTSPA({ ...config, locale: 'fr' });
    await initializeGTSPA({
      ...config,
      locale: 'de',
      localeCookieName: 'custom-locale',
    });
    loader.release('fr');
    await pending;
    expect(getLocale()).toBe('de');
    expect(document.documentElement.lang).toBe('de');
    expect(document.cookie).toContain('custom-locale=de');
  });

  it('does not commit a provider load from a replaced configuration', async () => {
    const loader = gatedLoader(['fr']);
    setupGT({}, loader.load);
    const target = mountHarness({ component: LocaleButtons, locale: 'fr' });
    initializeGT({ defaultLocale: 'de' });
    loader.release('fr');
    await settle();
    expect(shown(target).locale).toBe('en');
    expect(getLocale()).toBe('de');
  });

  it.each(['provider', 'SPA'])(
    'preserves a newer cookie during %s startup',
    async (runtime) => {
      const loader = gatedLoader(['fr']);
      const config = {
        defaultLocale: 'en',
        locales: ['fr', 'de'],
        localeCookieName: 'custom-locale',
        loadTranslations: loader.load,
      };
      document.cookie = 'custom-locale=fr; path=/';
      let pending: Promise<void> | undefined;
      if (runtime === 'SPA') pending = initializeGTSPA(config);
      else {
        initializeGT(config);
        mountHarness({ component: LocaleButtons });
      }
      document.cookie = 'custom-locale=de; path=/';
      loader.release('fr');
      await pending;
      await vi.waitFor(() => expect(getLocale()).toBe('fr'));
      expect(document.documentElement.lang).toBe('fr');
      expect(document.cookie).toContain('custom-locale=de');
      await setLocale('fr');
      expect(document.cookie).toContain('custom-locale=fr');
    }
  );

  it.each([true, false])(
    'keeps the remaining browser root when newest unmounts first: %s',
    async (newestFirst) => {
      setupGT(catalog);
      const root = (locale: string) =>
        mount(Harness, {
          target: document.body,
          props: { component: LocaleButtons, locale, translations: {} },
        });
      const first = root('fr');
      flushSync();
      const second = root('ar');
      flushSync();
      expect(getLocale()).toBe('ar');
      await unmount(newestFirst ? second : first);
      try {
        expect(getLocale()).toBe(newestFirst ? 'fr' : 'ar');
        expect(document.documentElement.lang).toBe(getLocale());
        expect(document.documentElement.dir).toBe(newestFirst ? 'ltr' : 'rtl');
        await setLocale('de');
        flushSync();
        expect(shown(document.body).text).toBe('Hallo lieber Ada');
      } finally {
        await unmount(newestFirst ? first : second);
      }
      expect(getLocale()).toBe('en');
    }
  );

  it('shares SPA tags and reactive component state, preferring the cookie to navigator', async () => {
    setupGT();
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    expect(() => t`Saved`).toThrow('initializeGTSPA');
    document.cookie = 'custom-locale=fr; path=/';
    const hash = hashSource({ source: 'Saved', dataFormat: 'MESSAGE_TREE' });
    await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['fr'],
      localeCookieName: 'custom-locale',
      loadTranslations: async () => ({ [hash]: 'Enregistré' }),
    });
    const target = document.createElement('div');
    const component = mount(Strings, { target });
    cleanup = () => unmount(component);
    const saved = msg`Saved`;
    expect(t`Saved`).toBe('Enregistré');
    expect(m(saved)).toBe('Enregistré');
    expect(target.querySelector('.msg')?.textContent).toBe('Enregistré');
    const overlay = mount(Harness, {
      target,
      props: { component: Strings, locale: 'en' },
    });
    flushSync();
    expect(getLocale()).toBe('en');
    await unmount(overlay);
    expect(getLocale()).toBe('fr');
    expect(document.cookie).toContain('custom-locale=fr');
    await setLocale('fr');
    expect(reload).not.toHaveBeenCalled();
    await setLocale('en');
    expect(document.cookie).toContain('custom-locale=en');
    expect(reload).toHaveBeenCalledOnce();
    flushSync();
    expect(m(saved)).toBe('Saved');
    expect(target.querySelector('.msg')?.textContent).toBe('Saved');
  });
});

describe('overlapping locale changes', () => {
  it('setLocale: the last requested locale wins when an earlier load finishes later', async () => {
    const loader = gatedLoader(['fr']);
    setupGT({}, loader.load);
    const target = mountHarness({ component: LocaleButtons, locale: 'en' });

    click(target, 'fr');
    click(target, 'de');
    await settle();
    expect(shown(target)).toEqual({ locale: 'de', text: 'Hallo lieber Ada' });

    loader.release('fr');
    await settle();
    expect(shown(target)).toEqual({ locale: 'de', text: 'Hallo lieber Ada' });
  });

  it('setLocale: the last requested locale wins when it finishes later', async () => {
    const loader = gatedLoader(['de']);
    setupGT({}, loader.load);
    const target = mountHarness({ component: LocaleButtons, locale: 'en' });

    click(target, 'fr');
    click(target, 'de');
    await settle();
    expect(shown(target)).toEqual({ locale: 'en', text: 'Hello dear Ada!' });

    loader.release('de');
    await settle();
    expect(shown(target)).toEqual({ locale: 'de', text: 'Hallo lieber Ada' });
  });

  it('setLocale: switching back to the current locale cancels a pending switch', async () => {
    const loader = gatedLoader(['fr']);
    setupGT({}, loader.load);
    const target = mountHarness({ component: LocaleButtons, locale: 'en' });

    click(target, 'fr');
    click(target, 'en');
    await settle();
    loader.release('fr');
    await settle();
    expect(shown(target)).toEqual({ locale: 'en', text: 'Hello dear Ada!' });
  });

  it('follows the latest <GTProvider locale> when the provider loads translations', async () => {
    const loader = gatedLoader(['fr']);
    setupGT({}, loader.load);
    const props = $state<Record<string, unknown>>({
      component: LocaleButtons,
      locale: 'en',
    });
    const target = mountHarness(props);

    props.locale = 'fr';
    flushSync();
    props.locale = 'de';
    flushSync();
    await settle();
    loader.release('fr');
    await settle();
    expect(shown(target)).toEqual({ locale: 'de', text: 'Hallo lieber Ada' });
  });

  it('returns to the source when <GTProvider locale> changes back during a load', async () => {
    const loader = gatedLoader(['fr']);
    setupGT({}, loader.load);
    const props = $state<Record<string, unknown>>({
      component: LocaleButtons,
      locale: 'en',
    });
    const target = mountHarness(props);

    // A URL-routed provider: /p/fr, then back to /p/en before fr loads.
    props.locale = 'fr';
    flushSync();
    props.locale = 'en';
    flushSync();
    await settle();
    loader.release('fr');
    await settle();
    expect(shown(target)).toEqual({ locale: 'en', text: 'Hello dear Ada!' });
  });

  it('preloaded <GTProvider> translations cancel a pending setLocale', async () => {
    const loader = gatedLoader(['fr']);
    setupGT({}, loader.load);
    const props = $state<Record<string, unknown>>({
      component: LocaleButtons,
      locale: 'en',
    });
    const target = mountHarness(props);

    click(target, 'fr');
    props.locale = 'de';
    props.translations = catalog.de;
    flushSync();
    loader.release('fr');
    await settle();
    expect(shown(target)).toEqual({ locale: 'de', text: 'Hallo lieber Ada' });
  });
});

describe('locale loading failures', () => {
  it.each(['provider', 'SPA'])(
    'keeps the saved locale when %s startup fails',
    async (runtime) => {
      document.cookie = 'custom-locale=fr; path=/';
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const config = {
        defaultLocale: 'en',
        locales: ['fr'],
        localeCookieName: 'custom-locale',
        loadTranslations: async () => {
          throw new Error('offline');
        },
      };
      if (runtime === 'SPA') {
        await initializeGTSPA(config);
      } else {
        initializeGT(config);
        mountHarness({ component: LocaleButtons });
        expect(document.cookie).toContain('custom-locale=fr');
      }
      await vi.waitFor(() =>
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining('could not load translations for "fr"')
        )
      );
      expect(getLocale()).toBe('en');
      expect(document.cookie).toContain('custom-locale=fr');
    }
  );

  it('warns instead of leaking an unhandled rejection when <GTProvider locale> fails to load', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => rejections.push(reason);
    process.on('unhandledRejection', onRejection);
    try {
      setupGT({}, async (locale) => {
        if (locale === 'fr') throw new Error('404: no fr translations');
        return catalog[locale] ?? {};
      });
      const props = $state<Record<string, unknown>>({
        component: LocaleButtons,
        locale: 'en',
      });
      const target = mountHarness(props);
      props.locale = 'fr';
      flushSync();
      await settle();
      await settle();
      expect(shown(target)).toEqual({ locale: 'en', text: 'Hello dear Ada!' });
    } finally {
      process.off('unhandledRejection', onRejection);
      vi.unstubAllEnvs();
    }
    expect(rejections).toEqual([]);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('could not load translations for "fr"')
    );
  });
});
