import { createElement, type ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockConditionStore,
  mockCreateOrUpdateBrowserConditionStore,
  mockEnsureInitialized,
  mockGetTranslationsSnapshot,
  mockProvider,
  mockReplaceWithLocaleURL,
  pluginModule,
} = vi.hoisted(() => ({
  mockConditionStore: {
    getLocale: vi.fn(() => 'fr'),
    getRegion: vi.fn(() => undefined),
    getEnableI18n: vi.fn(() => true),
  },
  mockCreateOrUpdateBrowserConditionStore: vi.fn(),
  mockEnsureInitialized: vi.fn(),
  mockGetTranslationsSnapshot: vi.fn(
    async (): Promise<Record<string, string>> => ({})
  ),
  mockProvider: vi.fn((props: { locale: string }) => props.locale),
  mockReplaceWithLocaleURL: vi.fn(),
  pluginModule: { localeRoutingEnabled: true },
}));

vi.mock('gt-react', () => ({
  createOrUpdateBrowserConditionStore: mockCreateOrUpdateBrowserConditionStore,
}));

vi.mock('@generaltranslation/react-core/pure', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@generaltranslation/react-core/pure')
  >()),
  getReadonlyConditionStore: () => mockConditionStore,
  getTranslationsSnapshot: mockGetTranslationsSnapshot,
}));

vi.mock('../../provider/GTProvider.client', () => ({
  GTProvider: mockProvider,
}));

vi.mock('../../setup/initializeGT.client', () => ({
  ensureInitialized: mockEnsureInitialized,
}));

// As the plugin does, resolve to the enabled or disabled locale routing module.
vi.mock('gt-tanstack-start/internal/localeRouting', async () => {
  const enabled = await vi.importActual<
    typeof import('../../internal/localeRouting.enabled')
  >('../../internal/localeRouting.enabled');
  const disabled = await vi.importActual<
    typeof import('../../internal/localeRouting.disabled')
  >('../../internal/localeRouting.disabled');
  return {
    getRouterLocaleRewrite: (
      ...args: Parameters<typeof enabled.getRouterLocaleRewrite>
    ) =>
      (pluginModule.localeRoutingEnabled
        ? enabled
        : disabled
      ).getRouterLocaleRewrite(...args),
    replaceWithLocaleURL: (
      ...args: Parameters<typeof enabled.replaceWithLocaleURL>
    ) =>
      pluginModule.localeRoutingEnabled
        ? mockReplaceWithLocaleURL(...args)
        : disabled.replaceWithLocaleURL(...args),
  };
});

import { initializeI18nConfig } from '@generaltranslation/react-core/pure';
import { setupRouterGTIntegration } from '../setupRouterGTIntegration.client';
import type { GTRouterOptions } from '../types';

function createRouter(options: GTRouterOptions = {}) {
  const router = {
    options,
    update: vi.fn((next: Partial<GTRouterOptions>) => {
      router.options = { ...router.options, ...next };
    }),
    history: { location: { state: {} }, replace: vi.fn() },
  };
  return router;
}

type WrapComponent = (props: {
  children: string;
}) => ReactElement<{ children: ReactElement<Record<string, unknown>> }>;

function renderOrSuspend(Wrap: WrapComponent): unknown {
  try {
    return Wrap({ children: 'app' });
  } catch (thrown) {
    return thrown;
  }
}

function rewritePathname(
  options: GTRouterOptions,
  direction: 'input' | 'output',
  pathname: string
) {
  const url = new URL(`https://example.com${pathname}`);
  const result = options.rewrite?.[direction]?.({ url });
  return result instanceof URL ? result.pathname : url.pathname;
}

const gtState = {
  locale: 'zh',
  region: 'TW',
  enableI18n: true,
  translations: {},
};

describe.sequential('setupRouterGTIntegration client', () => {
  beforeEach(() => {
    Reflect.deleteProperty(globalThis, '__generaltranslation');
    initializeI18nConfig({ defaultLocale: 'en', locales: ['en', 'fr', 'zh'] });
    mockCreateOrUpdateBrowserConditionStore.mockReset();
    mockEnsureInitialized.mockClear();
    mockGetTranslationsSnapshot.mockClear();
    mockReplaceWithLocaleURL.mockClear();
    pluginModule.localeRoutingEnabled = true;
  });

  it('installs the locale rewrite at setup, before hydration', () => {
    const router = createRouter();

    setupRouterGTIntegration({ router });

    expect(mockEnsureInitialized).toHaveBeenCalledOnce();
    expect(router.update).toHaveBeenCalledOnce();
    expect(rewritePathname(router.options, 'input', '/fr/about')).toBe(
      '/about'
    );
    expect(rewritePathname(router.options, 'output', '/about')).toBe(
      '/fr/about'
    );
  });

  it('applies hydrated GT state before the app hydrate callback', async () => {
    const appHydrate = vi.fn();
    const router = createRouter({ hydrate: appHydrate });
    setupRouterGTIntegration({ router });

    const dehydrated = { app: true, gt: gtState };
    await router.options.hydrate?.(dehydrated);

    expect(mockCreateOrUpdateBrowserConditionStore).toHaveBeenCalledWith({
      locale: 'zh',
      region: 'TW',
      enableI18n: true,
    });
    expect(appHydrate).toHaveBeenCalledWith(dehydrated);
    expect(
      mockCreateOrUpdateBrowserConditionStore.mock.invocationCallOrder[0]
    ).toBeLessThan(appHydrate.mock.invocationCallOrder[0]);
  });

  it('still calls the app hydrate callback without GT state', async () => {
    const appHydrate = vi.fn();
    const router = createRouter({ hydrate: appHydrate });
    setupRouterGTIntegration({ router });

    await router.options.hydrate?.({ app: true });

    expect(mockCreateOrUpdateBrowserConditionStore).not.toHaveBeenCalled();
    expect(appHydrate).toHaveBeenCalledWith({ app: true });
  });

  it('leaves the app rewrite alone when opted out', () => {
    const appRewrite = { input: vi.fn() };
    const router = createRouter({ rewrite: appRewrite });

    setupRouterGTIntegration({ router, localeRewrite: false });

    expect(router.update.mock.calls[0][0]).not.toHaveProperty('rewrite');
    expect(router.options.rewrite).toBe(appRewrite);
  });

  it('leaves the app rewrite alone when locale routing is off', () => {
    pluginModule.localeRoutingEnabled = false;
    const router = createRouter();

    setupRouterGTIntegration({ router });

    expect(router.options.rewrite).toBeUndefined();
  });

  it('renders hydrated GT state without suspending', async () => {
    const router = createRouter();
    setupRouterGTIntegration({ router });
    await router.options.hydrate?.({ gt: gtState });
    const Wrap = router.options.Wrap as unknown as WrapComponent;

    expect(Wrap({ children: 'app' }).props.children.props).toEqual({
      ...gtState,
      children: 'app',
    });
    expect(mockGetTranslationsSnapshot).not.toHaveBeenCalled();
  });

  it('suspends Wrap without hydrated state until the client state loads', async () => {
    mockGetTranslationsSnapshot.mockResolvedValueOnce({ hello: 'bonjour' });
    const router = createRouter();
    setupRouterGTIntegration({ router });
    const Wrap = router.options.Wrap as unknown as WrapComponent;

    const suspended = renderOrSuspend(Wrap);
    expect(suspended).toBeInstanceOf(Promise);
    // The same pending promise is thrown until it settles.
    expect(renderOrSuspend(Wrap)).toBe(suspended);
    await suspended;

    expect(Wrap({ children: 'app' }).props.children.props).toEqual({
      locale: 'fr',
      region: undefined,
      enableI18n: true,
      translations: { hello: 'bonjour' },
      children: 'app',
    });
  });

  it('throws the load error from Wrap once client state fails to load', async () => {
    const error = new Error('load failed');
    mockGetTranslationsSnapshot.mockRejectedValueOnce(error);
    const router = createRouter();
    setupRouterGTIntegration({ router });
    const Wrap = router.options.Wrap as unknown as WrapComponent;

    await expect(renderOrSuspend(Wrap)).rejects.toBe(error);
    expect(renderOrSuspend(Wrap)).toBe(error);
  });

  it('hydrates a prerendered SPA shell with its own state, then renders the visitor state', async () => {
    mockGetTranslationsSnapshot.mockResolvedValueOnce({ hello: 'bonjour' });
    const appHydrate = vi.fn();
    const router = createRouter({ hydrate: appHydrate });
    setupRouterGTIntegration({ router });
    const shellState = {
      locale: 'en',
      enableI18n: true,
      translations: {},
    };

    await router.options.hydrate?.({ gt: { ...shellState, shell: true } });

    // The condition store keeps the visitor's locale, and their state is
    // ready before the app hydrate callback runs.
    expect(mockCreateOrUpdateBrowserConditionStore).not.toHaveBeenCalled();
    expect(mockGetTranslationsSnapshot).toHaveBeenCalledWith('fr');
    expect(
      mockGetTranslationsSnapshot.mock.invocationCallOrder[0]
    ).toBeLessThan(appHydrate.mock.invocationCallOrder[0]);
    const Wrap = router.options.Wrap as unknown as WrapComponent;
    const visitorState = {
      locale: 'fr',
      region: undefined,
      enableI18n: true,
      translations: { hello: 'bonjour' },
    };
    expect(Wrap({ children: 'app' }).props.children.props).toEqual({
      Provider: mockProvider,
      shell: shellState,
      state: visitorState,
      children: 'app',
    });
    // React renders the server snapshot while hydrating, so the first render
    // matches the shell HTML.
    expect(
      renderToString(createElement(router.options.Wrap!, null, 'app'))
    ).toBe('en');
    // The provider must not save the shell's locale to the visitor's cookies.
    expect(mockProvider).toHaveBeenLastCalledWith(
      expect.objectContaining({ locale: 'en', _syncConditions: false }),
      undefined
    );
  });

  it("moves an SPA shell visitor onto their locale's URL", async () => {
    const router = createRouter();
    setupRouterGTIntegration({ router });

    await router.options.hydrate?.({
      gt: { ...gtState, locale: 'en', shell: true },
    });

    // The visitor's locale, not the shell's.
    expect(mockReplaceWithLocaleURL).toHaveBeenCalledWith(router, 'fr');
  });

  it.each([
    {
      name: 'server-rendered state, which the server already redirected',
      options: {},
      dehydrated: { gt: gtState },
    },
    {
      name: 'an app that opted out of the rewrite',
      options: { localeRewrite: false as const },
      dehydrated: { gt: { ...gtState, shell: true } },
    },
  ])('leaves the URL alone for $name', async ({ options, dehydrated }) => {
    const router = createRouter();
    setupRouterGTIntegration({ router, ...options });

    await router.options.hydrate?.(dehydrated);

    expect(mockReplaceWithLocaleURL).not.toHaveBeenCalled();
  });

  it('integrates a router only once', async () => {
    const appHydrate = vi.fn();
    const router = createRouter({ hydrate: appHydrate });

    setupRouterGTIntegration({ router });
    setupRouterGTIntegration({ router });
    await router.options.hydrate?.({ gt: gtState });

    expect(router.update).toHaveBeenCalledOnce();
    expect(appHydrate).toHaveBeenCalledOnce();
    expect(mockCreateOrUpdateBrowserConditionStore).toHaveBeenCalledOnce();
  });

  it('registers router.invalidate on window.__gtLive.o when cookie routing is active', () => {
    const previousWindow = (globalThis as { window?: unknown }).window;
    const onSwitchCallbacks: Array<() => void> = [];
    const registerOnSwitch = vi.fn((fn: () => void) => {
      onSwitchCallbacks.push(fn);
      return () => {};
    });
    (globalThis as { window?: unknown }).window = {
      __gtLive: { o: registerOnSwitch },
    };

    try {
      // Path-routed router does not register on __gtLive.o
      const pathRouter = { ...createRouter(), invalidate: vi.fn() };
      setupRouterGTIntegration({ router: pathRouter });
      expect(registerOnSwitch).not.toHaveBeenCalled();

      // Explicit localeRewrite: false registers router.invalidate
      const optedOutRouter = { ...createRouter(), invalidate: vi.fn() };
      setupRouterGTIntegration({
        router: optedOutRouter,
        localeRewrite: false,
      });
      expect(registerOnSwitch).toHaveBeenCalledTimes(1);
      onSwitchCallbacks[0]();
      expect(optedOutRouter.invalidate).toHaveBeenCalledOnce();

      // Disabled localeRouting also registers router.invalidate
      pluginModule.localeRoutingEnabled = false;
      const cookieRouter = Object.assign(createRouter(), {
        invalidate: vi.fn(),
      });
      setupRouterGTIntegration({ router: cookieRouter });
      expect(registerOnSwitch).toHaveBeenCalledTimes(2);
      onSwitchCallbacks[1]();
      expect(cookieRouter.invalidate).toHaveBeenCalledOnce();

      // Safe when router.invalidate or window.__gtLive is absent
      const noInvalidateRouter = createRouter();
      setupRouterGTIntegration({ router: noInvalidateRouter });
      expect(registerOnSwitch).toHaveBeenCalledTimes(2);

      (globalThis as { window?: unknown }).window = {};
      const noLiveRouter = { ...createRouter(), invalidate: vi.fn() };
      expect(() =>
        setupRouterGTIntegration({ router: noLiveRouter })
      ).not.toThrow();
    } finally {
      if (previousWindow === undefined) {
        Reflect.deleteProperty(globalThis, 'window');
      } else {
        (globalThis as { window?: unknown }).window = previousWindow;
      }
    }
  });

  it('keeps GTRouterWrap condition snapshot current across disable-i18n and locale live switches in cookie-routing mode', async () => {
    const previousWindow = (globalThis as { window?: unknown }).window;
    const onSwitchCallbacks: Array<() => void> = [];
    let liveLocale: string | undefined;
    let liveEnableI18n: boolean | undefined;

    (globalThis as { window?: unknown }).window = {
      __gtLive: {
        o: (fn: () => void) => {
          onSwitchCallbacks.push(fn);
          return () => {};
        },
        l: () => liveLocale,
        g: () => liveEnableI18n,
      },
    };

    try {
      pluginModule.localeRoutingEnabled = false;
      const cookieRouter = Object.assign(createRouter(), {
        invalidate: vi.fn(),
      });
      setupRouterGTIntegration({ router: cookieRouter });

      await cookieRouter.options.hydrate?.({
        gt: {
          locale: 'en',
          region: undefined,
          enableI18n: true,
          translations: {},
        },
      });

      const Wrap = cookieRouter.options.Wrap as unknown as WrapComponent;
      expect(Wrap({ children: 'app' }).props.children.props).toMatchObject({
        locale: 'en',
        enableI18n: true,
      });

      // Step 1: disable i18n via cookie + live switch
      mockConditionStore.getLocale.mockReturnValue('en');
      mockConditionStore.getEnableI18n.mockReturnValue(false);
      liveEnableI18n = false;
      onSwitchCallbacks[0]();

      expect(cookieRouter.invalidate).toHaveBeenCalledTimes(1);
      expect(Wrap({ children: 'app' }).props.children.props).toMatchObject({
        locale: 'en',
        enableI18n: false,
      });

      // Step 2: switch locale to fr while i18n remains disabled
      mockConditionStore.getLocale.mockReturnValue('fr');
      mockConditionStore.getEnableI18n.mockReturnValue(false);
      liveLocale = 'fr';
      liveEnableI18n = false;
      onSwitchCallbacks[0]();

      expect(cookieRouter.invalidate).toHaveBeenCalledTimes(2);
      expect(Wrap({ children: 'app' }).props.children.props).toMatchObject({
        locale: 'fr',
        enableI18n: false,
      });
    } finally {
      mockConditionStore.getLocale.mockReturnValue('fr');
      mockConditionStore.getEnableI18n.mockReturnValue(true);
      if (previousWindow === undefined) {
        Reflect.deleteProperty(globalThis, 'window');
      } else {
        (globalThis as { window?: unknown }).window = previousWindow;
      }
    }
  });
});
