import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashSource } from 'generaltranslation/id';
import { getI18nCache } from 'gt-i18n/internal';
import type {
  Content,
  JsxChild,
  JsxElement,
  Variable,
} from '@generaltranslation/format';
import Greeting from './fixtures/Greeting.svelte';
import Harness from './fixtures/Harness.svelte';
import LocaleSwitcher from './fixtures/LocaleSwitcher.svelte';
import Strings from './fixtures/Strings.svelte';
import { getGT, initializeGT, loadTranslations, setLocale } from '../src';
import {
  hashOf,
  setupGT,
  setupRuntimeTranslation,
  translateMessage,
} from './helpers';

const greetingHash = hashOf('Greeting.svelte');

const bold = (children: JsxChild[]): JsxElement => ({
  t: 'b',
  i: 1,
  d: { ti: 'Gras' },
  c: children,
});
const name: Variable = { i: 2, v: 'v' };

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

function mountHarness(props: Record<string, unknown>) {
  const target = document.createElement('div');
  document.body.appendChild(target);
  const component = mount(Harness, { target, props: props as never });
  cleanup = () => unmount(component);
  flushSync();
  return target;
}

describe('<T> in the browser', () => {
  it('moves existing DOM nodes when a translation reorders content', () => {
    setupGT();
    const props = $state<Record<string, unknown>>({
      component: Greeting,
      props: { name: 'Ada' },
      locale: 'fr',
      translations: {
        [greetingHash]: ['Bonjour ', bold(['cher ', name]), ' !'],
      } satisfies Record<string, Content>,
    });
    const target = mountHarness(props);
    expect(target.textContent).toBe('Bonjour cher Ada !');
    const element = target.querySelector('b');

    props.translations = {
      [greetingHash]: [bold([name, ' chère']), ', bonjour !'],
    };
    flushSync();

    expect(target.textContent).toBe('Ada chère, bonjour !');
    expect(target.querySelector('b')).toBe(element);
    expect(element?.getAttribute('title')).toBe('Gras');
  });

  it('keeps the current render until the next locale has loaded', async () => {
    let release!: () => void;
    const loaded = new Promise<void>((resolve) => (release = resolve));
    setupGT({}, async (locale) => {
      if (locale !== 'fr') return {};
      await loaded;
      return { [greetingHash]: ['Salut ', bold([name])] };
    });

    const target = mountHarness({ component: LocaleSwitcher, locale: 'en' });
    expect(target.textContent).toContain('Hello dear Ada!');

    target.querySelector('button')!.click();
    flushSync();
    expect(target.textContent).toContain('Hello dear Ada!');

    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    flushSync();
    expect(target.textContent).toContain('Salut Ada');
  });
});

describe('translations passed to <GTProvider>', () => {
  const stringHash = hashSource({
    source: 'Saved',
    dataFormat: 'MESSAGE_TREE',
  });

  it.each(['prop', 'loader'])(
    'drops removed entries when navigation replaces a same-locale snapshot from the %s',
    async (source) => {
      const translations = { [stringHash]: 'Enregistré' };
      setupGT({ fr: translations });
      const props = $state<Record<string, unknown>>({
        component: Strings,
        locale: 'fr',
        translations: source === 'prop' ? translations : undefined,
      });
      const target = mountHarness(props);
      await vi.waitFor(() =>
        expect(target.querySelector('.msg')?.textContent).toBe('Enregistré')
      );
      props.translations = {};
      flushSync();
      expect(target.querySelector('.msg')?.textContent).toBe('Saved');
      const t = await getGT('fr');
      expect(t`Saved`).toBe('Saved');
      expect((await loadTranslations('fr')).translations).toEqual({});
    }
  );

  it('drops hydrated entries after switching away and loading the locale again', async () => {
    setupGT();
    const props = $state<Record<string, unknown>>({
      component: Strings,
      locale: 'fr',
      translations: { [stringHash]: 'Ancien' },
    });
    const target = mountHarness(props);
    const t = await getGT('fr');
    await setLocale('en');
    await setLocale('fr');
    flushSync();
    expect(target.querySelector('.msg')?.textContent).toBe('Ancien');

    props.translations = {};
    flushSync();
    expect(target.querySelector('.msg')?.textContent).toBe('Saved');
    expect(t`Saved`).toBe('Saved');
    expect((await getGT('fr'))`Saved`).toBe('Saved');
  });

  it.each([true, false])(
    'restores another locale after a temporary root (previously loaded: %s)',
    async (loaded) => {
      setupGT({ fr: { [stringHash]: 'Enregistré' } });
      const target = mountHarness({ component: Strings, locale: 'en' });
      if (loaded) await setLocale('fr');
      await setLocale('de');
      const overlay = mount(Harness, {
        target: document.body,
        props: {
          component: Strings,
          locale: 'fr',
          translations: { [stringHash]: 'Temporaire' },
        },
      });
      flushSync();
      try {
        expect((await getGT())`Saved`).toBe('Temporaire');
      } finally {
        await unmount(overlay);
      }
      expect((await getGT('fr'))`Saved`).toBe('Enregistré');
      await setLocale('fr');
      flushSync();
      expect(target.querySelector('.msg')?.textContent).toBe('Enregistré');
    }
  );

  it('releases the unmounted catalog while a different locale is active', async () => {
    setupGT({ fr: { [stringHash]: 'Enregistré' } });
    const temporary = mount(Harness, {
      target: document.body,
      props: {
        component: Strings,
        locale: 'fr',
        translations: { [stringHash]: 'Temporaire' },
      },
    });
    flushSync();
    mountHarness({ component: Strings, locale: 'de', translations: {} });
    await unmount(temporary);
    expect((await getGT('fr'))`Saved`).toBe('Enregistré');
  });

  it('restores the active catalog when two roots share a locale', async () => {
    setupGT();
    const props = $state({
      component: Strings,
      locale: 'fr',
      translations: { [stringHash]: 'Enregistré' },
    });
    const target = mountHarness(props);
    const overlay = mount(Harness, {
      target: document.body,
      props: { component: Strings, locale: 'fr', translations: {} },
    });
    flushSync();
    try {
      props.translations = { [stringHash]: 'Sauvegardé' };
      flushSync();
      expect(target.querySelector('.msg')?.textContent).toBe('Sauvegardé');
      expect((await getGT())`Saved`).toBe('Saved');
    } finally {
      await unmount(overlay);
    }
    expect((await getGT())`Saved`).toBe('Sauvegardé');
  });

  // Client-side navigation does not rerun the layout load function, so the
  // provider's translations are never passed again.
  it.each([undefined, 1000])(
    'retains snapshots with cacheExpiryTime=%s',
    (cacheExpiryTime) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      initializeGT({ defaultLocale: 'en', locales: ['fr'], cacheExpiryTime });
      const props = $state<Record<string, unknown>>({
        component: Greeting,
        props: { name: 'Ada' },
        locale: 'fr',
        translations: {
          [greetingHash]: ['Bonjour ', bold([name])],
          [stringHash]: 'Enregistré',
        } satisfies Record<string, Content>,
      });
      const target = mountHarness(props);
      expect(target.textContent).toBe('Bonjour Ada');

      vi.advanceTimersByTime(61_000);
      props.component = Strings;
      flushSync();
      expect(target.querySelector('.msg')?.textContent).toBe('Enregistré');
      expect(target.querySelector('.locale')?.textContent).toBe('fr');
      props.component = Greeting;
      flushSync();
      expect(target.textContent).toBe('Bonjour Ada');
    }
  );

  it('expire after an explicit cacheExpiryTime', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    delete (globalThis as { __generaltranslation?: unknown })
      .__generaltranslation;
    initializeGT({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      cacheExpiryTime: 1000,
    });
    getI18nCache().updateTranslations({ fr: { [stringHash]: 'Enregistré' } });
    const lookup = () =>
      getI18nCache().lookupTranslation('fr', 'Saved', {
        $format: 'MESSAGE_TREE',
        $_hash: stringHash,
      } as never);
    expect(lookup()).toBe('Enregistré');
    vi.advanceTimersByTime(2000);
    expect(lookup()).toBeUndefined();
  });
});

describe('nested <GTProvider>s', () => {
  it('keeps an override out of the browser root catalog', async () => {
    setupGT();
    const hash = hashSource({ source: 'Saved', dataFormat: 'MESSAGE_TREE' });
    const target = mountHarness({
      component: Harness,
      props: {
        component: Strings,
        locale: 'fr',
        translations: { [hash]: 'Sauvegardé' },
      },
      locale: 'fr',
      translations: { [hash]: 'Enregistré' },
    });
    expect(target.querySelector('.msg')?.textContent).toBe('Sauvegardé');
    const t = await getGT();
    expect(t`Saved`).toBe('Enregistré');
  });

  it('follows updates to an inherited snapshot without remounting', () => {
    setupGT();
    const hash = hashSource({ source: 'Saved', dataFormat: 'MESSAGE_TREE' });
    const outer = $state<Record<string, unknown>>({
      component: Harness,
      props: { component: Strings, locale: 'fr', translations: {} },
      locale: 'fr',
      translations: { [hash]: 'Enregistré' },
    });
    const target = mountHarness(outer);
    expect(target.querySelector('.msg')?.textContent).toBe('Enregistré');
    outer.translations = { [hash]: 'Sauvegardé' };
    flushSync();
    expect(target.querySelector('.msg')?.textContent).toBe('Sauvegardé');
  });
});

describe('translations loaded by setLocale()', () => {
  it('still translate when the cache cannot keep them', async () => {
    initializeGT({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      cacheExpiryTime: 0,
      loadTranslations: async () => ({
        [greetingHash]: ['Salut ', bold([name])],
      }),
    });
    const target = mountHarness({ component: LocaleSwitcher, locale: 'en' });

    target.querySelector('button')!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    flushSync();
    expect(target.textContent).toContain('Salut Ada');
  });
});

describe('dev hot reload in the browser', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'development');
    // Node's Request rejects jsdom's AbortSignal, which the API client passes.
    vi.stubGlobal(
      'Request',
      class extends Request {
        constructor(input: RequestInfo, init?: RequestInit) {
          super(input, { ...init, signal: undefined });
        }
      }
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('re-renders strings when a missing translation arrives', async () => {
    const requests = setupRuntimeTranslation(translateMessage);
    const props = $state<Record<string, unknown>>({
      component: Strings,
      locale: 'fr',
      translations: {},
    });
    const target = mountHarness(props);
    expect(target.querySelector('.gt')?.textContent).toBe('Hello, Ada!');

    await vi.waitFor(() => {
      flushSync();
      expect(target.querySelector('.gt')?.textContent).toBe('[fr] Hello, Ada!');
      expect(target.querySelector('.msg')?.textContent).toBe('[fr] Saved');
    });
    props.translations = {};
    flushSync();
    expect(target.querySelector('.msg')?.textContent).toBe('[fr] Saved');
    expect(requests).toHaveLength(2);
  });

  it('requests a translation once when the cache cannot keep it', async () => {
    const requests = setupRuntimeTranslation(translateMessage, {
      cacheExpiryTime: 0,
    });

    vi.useFakeTimers();
    mountHarness({ component: Strings, locale: 'fr', translations: {} });
    await vi.advanceTimersByTimeAsync(500);
    flushSync();

    expect(requests).toHaveLength(2);
  });
});
