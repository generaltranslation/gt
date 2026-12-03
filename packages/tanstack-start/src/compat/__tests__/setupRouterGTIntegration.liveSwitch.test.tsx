import { createElement, type ComponentType, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { compatPluginModule, loadDictionarySpy } = vi.hoisted(() => {
  const spy = vi.fn(async (locale: string) =>
    locale === 'fr' ? { greeting: 'Bonjour' } : {}
  );
  return {
    loadDictionarySpy: spy,
    compatPluginModule: {
      dictionary: { greeting: 'Hello' },
      loadDictionary: spy,
    },
  };
});

vi.mock('react', async () =>
  vi.importActual(
    new URL('../../../../react/node_modules/react/index.js', import.meta.url)
      .pathname
  )
);
vi.mock('react-dom/server', async () =>
  vi.importActual(
    new URL(
      '../../../../react/node_modules/react-dom/server.node.js',
      import.meta.url
    ).pathname
  )
);
vi.mock('gt-react', async () =>
  vi.importActual(
    new URL(
      '../../../node_modules/gt-react/dist/index.client.mjs',
      import.meta.url
    ).pathname
  )
);
vi.mock('gt-react/compat', async () =>
  vi.importActual(
    new URL(
      '../../../node_modules/gt-react/dist/compat.client.mjs',
      import.meta.url
    ).pathname
  )
);
vi.mock('gt-tanstack-start/internal/_config', () => ({
  config: { defaultLocale: 'en', locales: ['en', 'fr'] },
  loadTranslations: undefined,
}));
vi.mock('gt-tanstack-start/internal/_compat-config', () => compatPluginModule);
vi.mock('gt-tanstack-start/internal/localeRouting', async () => {
  return vi.importActual('../../internal/localeRouting.disabled');
});

import { useSetEnableI18n, useSetLocale, useSetRegion } from 'gt-react';
import { useTranslations } from 'gt-react/compat';
import type { GTRouterOptions } from '../../router/types';
import { setupRouterGTIntegration } from '../setupRouterGTIntegration.client';

function installCookieDocument() {
  const jar = new Map<string, string>();
  const doc = {
    documentElement: { lang: 'en' },
    get cookie() {
      return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    },
    set cookie(entry: string) {
      const [pair] = entry.split(';');
      const eq = pair.indexOf('=');
      if (eq === -1) return;
      const key = pair.slice(0, eq).trim();
      const val = pair.slice(eq + 1).trim();
      if (val === '') jar.delete(key);
      else jar.set(key, val);
    },
  };
  return { doc, jar };
}

function createLiveRuntime() {
  const hooks = new Set<() => void>();
  const subs = new Set<() => void>();
  let ver = 0;
  let switched: string | undefined;
  let enabled: boolean | undefined;
  return {
    r(state: { locale: string; region?: string; enableI18n?: boolean }) {
      switched = state.locale;
      if (state.enableI18n !== undefined) enabled = state.enableI18n;
      ver++;
      subs.forEach((fn) => fn());
      hooks.forEach((fn) => fn());
    },
    o(fn: () => void) {
      hooks.add(fn);
      return () => {
        hooks.delete(fn);
      };
    },
    u(fn: () => void) {
      subs.add(fn);
      return () => {
        subs.delete(fn);
      };
    },
    v: () => ver,
    l: () => switched,
    g: () => enabled,
  };
}

describe.sequential('compat live-switch end-to-end with useTranslations', () => {
  const previousWindow = (globalThis as { window?: unknown }).window;
  const previousDocument = (globalThis as { document?: unknown }).document;
  const previousNavigator = Object.getOwnPropertyDescriptor(
    globalThis,
    'navigator'
  );

  beforeEach(() => {
    vi.clearAllMocks();
    const { doc } = installCookieDocument();
    const live = createLiveRuntime();
    (globalThis as { document?: unknown }).document = doc;
    (globalThis as { window?: unknown }).window = {
      document: doc,
      location: { reload: vi.fn(), pathname: '/' },
      __gtLive: live,
    };
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { languages: ['en'] },
    });
  });

  afterEach(() => {
    if (previousWindow === undefined) {
      Reflect.deleteProperty(globalThis, 'window');
    } else {
      (globalThis as { window?: unknown }).window = previousWindow;
    }
    if (previousDocument === undefined) {
      Reflect.deleteProperty(globalThis, 'document');
    } else {
      (globalThis as { document?: unknown }).document = previousDocument;
    }
    if (previousNavigator) {
      Object.defineProperty(globalThis, 'navigator', previousNavigator);
    } else {
      Reflect.deleteProperty(globalThis, 'navigator');
    }
  });

  it('loads the target dictionary and renders French text via useTranslations() after a public locale switch, while preserving it on region/enable updates', async () => {
    const router = {
      options: {} as GTRouterOptions,
      update: vi.fn((next: Partial<GTRouterOptions>) => {
        router.options = { ...router.options, ...next };
      }),
      invalidate: vi.fn(),
      history: { location: { state: {} }, replace: vi.fn() },
    };

    setupRouterGTIntegration({ router });
    await router.options.hydrate?.({
      gt: {
        locale: 'en',
        region: undefined,
        enableI18n: true,
        translations: {},
        dictionaries: {},
      },
    });

    let setLocale!: ReturnType<typeof useSetLocale>;
    let setRegion!: ReturnType<typeof useSetRegion>;
    let setEnableI18n!: ReturnType<typeof useSetEnableI18n>;

    function Greeting() {
      const t = useTranslations();
      setLocale = useSetLocale();
      setRegion = useSetRegion();
      setEnableI18n = useSetEnableI18n();
      return createElement('span', null, t('greeting'));
    }

    const render = () =>
      renderToString(
        createElement(
          router.options.Wrap as ComponentType<{ children: ReactNode }>,
          null,
          createElement(Greeting)
        )
      );

    expect(render()).toBe('<span>Hello</span>');
    expect(loadDictionarySpy).not.toHaveBeenCalled();

    // Public locale switch to French
    setLocale('fr');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(loadDictionarySpy).toHaveBeenCalledTimes(1);
    expect(loadDictionarySpy).toHaveBeenCalledWith('fr');
    expect(router.invalidate).toHaveBeenCalledTimes(1);
    expect(render()).toBe('<span>Bonjour</span>');

    // Region-only update preserves French dictionary without calling loader again
    setRegion('CA');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(loadDictionarySpy).toHaveBeenCalledTimes(1);
    expect(render()).toBe('<span>Bonjour</span>');

    // Disable i18n renders source text while preserving the loaded French dictionary
    setEnableI18n(false);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(loadDictionarySpy).toHaveBeenCalledTimes(1);
    expect(render()).toBe('<span>Hello</span>');

    // Re-enable i18n renders French again without re-calling loader
    setEnableI18n(true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(loadDictionarySpy).toHaveBeenCalledTimes(1);
    expect(render()).toBe('<span>Bonjour</span>');
  });
});
