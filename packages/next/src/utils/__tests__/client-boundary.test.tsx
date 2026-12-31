// @vitest-environment jsdom
import { defaultLocaleCookieName } from '@generaltranslation/web/cookies';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { switchLocaleHeader, switchPathHeader } from '../headers';

const {
  mockGetI18nConfig,
  mockGTProvider,
  mockInitializeGTClient,
  mockPathname,
  mockRefreshServerComponents,
  mockReplace,
  mockReloadBrowserPage,
} = vi.hoisted(() => ({
  mockGetI18nConfig: vi.fn(),
  mockGTProvider: vi.fn(
    ({ children }: { children?: React.ReactNode }) => children
  ),
  mockInitializeGTClient: vi.fn(),
  mockPathname: vi.fn(),
  mockRefreshServerComponents: vi.fn(),
  mockReplace: vi.fn(),
  mockReloadBrowserPage: vi.fn(),
}));

vi.mock('@generaltranslation/react-core/pure', () => ({
  getI18nConfig: mockGetI18nConfig,
}));

vi.mock('gt-react', () => ({
  GtInternalSnapshotProvider: mockGTProvider,
  LocaleSelector: () => null,
}));

vi.mock('next/navigation', () => ({
  usePathname: mockPathname,
  useRouter: () => ({ refresh: mockRefreshServerComponents }),
}));

vi.mock('../../setup/initGT.client', () => ({
  initializeGTClient: mockInitializeGTClient,
}));

const ROUTING_COOKIE = 'generaltranslation.locale-routing-enabled';
const CUSTOM_ROUTING_COOKIE = 'my-routing';
const CUSTOM_REFERRER_COOKIE = 'my-referrer';
const EVERY_PATH = '.*';
const roots: Root[] = [];

type Conditions = { locale: string };
type ProviderProps = Conditions & { _reload: (conditions: Conditions) => void };

function stubPathname(pathname: string) {
  mockPathname.mockReturnValue(pathname);
  vi.stubGlobal('location', {
    href: `https://example.test${pathname}?tab=1#intro`,
    pathname,
    replace: mockReplace,
    reload: mockReloadBrowserPage,
  });
}

function stubI18nConfig(overrides: Record<string, unknown> = {}) {
  mockGetI18nConfig.mockReturnValue({
    determineLocale: vi.fn(),
    getDefaultLocale: () => 'en',
    getLocaleCookieName: () => defaultLocaleCookieName,
    getLocales: () => ['en', 'en-GB', 'fr'],
    isGTServicesEnabled: () => false,
    resolveAliasLocale: (locale: string) => locale,
    standardizeLocale: (locale: string) => locale,
    ...overrides,
  });
}

async function mount(
  conditions: Conditions,
  supportsLocaleRefresh = true,
  cookiePolicy?: boolean
) {
  // Import after stubbing the environment because pathRegex is compiled at module load.
  const { Client_GTProvider } = await import('../client-boundary');
  const { GTCookies } = await import('../../provider/GTCookies');
  const root = createRoot(document.createElement('div'));
  roots.push(root);
  const provider = (
    <Client_GTProvider
      supportsLocaleRefresh={supportsLocaleRefresh}
      {...conditions}
      translations={{}}
    >
      content
    </Client_GTProvider>
  );
  await act(async () =>
    root.render(
      cookiePolicy === undefined ? (
        provider
      ) : (
        <GTCookies enabled={cookiePolicy}>{provider}</GTCookies>
      )
    )
  );
  return mockGTProvider.mock.calls.at(-1)![0] as unknown as ProviderProps;
}

async function unmountAll() {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
}

function expectSync(expected: { refresh?: number; reload?: number }) {
  expect(mockRefreshServerComponents).toHaveBeenCalledTimes(
    expected.refresh ?? 0
  );
  expect(mockReloadBrowserPage).toHaveBeenCalledTimes(expected.reload ?? 0);
  expect(mockReplace).not.toHaveBeenCalled();
}

describe('Client_GTProvider', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    // By default the current path is excluded from locale routing.
    stubPathname('/uk');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null)));
    vi.stubEnv('_GENERALTRANSLATION_PATH_REGEX', '^/(?!uk(?:/|$)).*');
    document.cookie = `${ROUTING_COOKIE}=true;path=/`;
    stubI18nConfig();
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(async () => {
    await unmountAll();
    vi.unstubAllEnvs();
    for (const name of [
      ROUTING_COOKIE,
      defaultLocaleCookieName,
      CUSTOM_ROUTING_COOKIE,
      CUSTOM_REFERRER_COOKIE,
    ]) {
      document.cookie = `${name}=;max-age=0;path=/`;
    }
    vi.unstubAllGlobals();
    globalThis.IS_REACT_ACT_ENVIRONMENT = false;
  });

  it.each(['en', 'es'])(
    'carries the selected locale %s in the URL when cookies are blocked',
    async (locale) => {
      const denied = () => {
        throw new DOMException('Blocked', 'SecurityError');
      };
      Object.defineProperty(document, 'cookie', {
        configurable: true,
        get: denied,
        set: denied,
      });
      try {
        stubPathname('/fr/about');
        vi.mocked(fetch).mockResolvedValue(
          new Response(null, {
            status: 204,
            headers: { [switchPathHeader]: `/${locale}/about` },
          })
        );
        const { _reload } = await mount({ locale: 'fr' });
        await act(async () => _reload({ locale }));
        expect(fetch).toHaveBeenCalledWith(
          globalThis.location.href,
          expect.objectContaining({
            method: 'HEAD',
            headers: { [switchLocaleHeader]: locale },
          })
        );
        expect(mockReplace).toHaveBeenCalledWith(
          `https://example.test/${locale}/about?tab=1#intro`
        );
        expect(mockRefreshServerComponents).not.toHaveBeenCalled();
        expect(mockReloadBrowserPage).not.toHaveBeenCalled();
      } finally {
        Reflect.deleteProperty(document, 'cookie');
      }
    }
  );

  it('does not guess a URL without middleware when the cookie is missing', async () => {
    stubPathname('/about');
    document.cookie = `${ROUTING_COOKIE}=;max-age=0;path=/`;
    const { _reload } = await mount({ locale: 'en' });
    await act(async () => _reload({ locale: 'fr' }));
    expectSync({ refresh: 1 });
  });

  it('ignores a pending switch after the user reselects the current locale', async () => {
    stubPathname('/about');
    vi.mocked(fetch).mockResolvedValue(
      new Response(null, {
        status: 204,
        headers: { [switchPathHeader]: '/fr/about' },
      })
    );
    const { _reload } = await mount({ locale: 'en' });
    await act(async () => {
      _reload({ locale: 'fr' });
      _reload({ locale: 'en' });
    });
    expectSync({ refresh: 1 });
  });

  it('keeps an unprefixed path when locale routing is disabled and writes are ignored', async () => {
    stubPathname('/about');
    document.cookie = `${ROUTING_COOKIE}=false;path=/`;
    const { _reload } = await mount({ locale: 'en' });
    _reload({ locale: 'fr' });
    expect(fetch).not.toHaveBeenCalled();
    expectSync({ refresh: 1 });
  });

  it('falls back to a document reload for the default locale when HEAD is rejected', async () => {
    stubPathname('/fr/nested');
    stubI18nConfig({ determineLocale: () => 'fr' });
    vi.stubGlobal('location', {
      href: 'https://example.test/fr/nested?tab=1#intro',
      pathname: '/fr/nested',
      reload: mockReloadBrowserPage,
      replace: vi.fn(),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status: 405 }))
    );
    const { _reload } = await mount({ locale: 'fr' }, true, true);
    document.cookie = `${defaultLocaleCookieName}=en;path=/`;
    await act(async () => _reload({ locale: 'en' }));
    expect(fetch).toHaveBeenCalledTimes(1);
    expectSync({ reload: 1 });
  });

  it.each([true, false, undefined])(
    'skips the switch probe when configured routing is off (cookies: %s)',
    async (enabled) => {
      vi.stubEnv(
        '_GENERALTRANSLATION_MIDDLEWARE_CONFIG',
        JSON.stringify({ localeRouting: false })
      );
      stubPathname('/about');
      document.cookie = `${ROUTING_COOKIE}=;max-age=0;path=/`;
      const { _reload } = await mount({ locale: 'en' }, true, enabled);
      _reload({ locale: 'fr' });
      expect(fetch).not.toHaveBeenCalled();
      expectSync({ refresh: 1 });
    }
  );

  it('refreshes immediately after a successful cookie write without middleware or a policy', async () => {
    document.cookie = `${ROUTING_COOKIE}=;max-age=0;path=/`;
    stubPathname('/about');
    vi.stubGlobal('fetch', vi.fn());
    const { _reload } = await mount({ locale: 'fr' });
    document.cookie = `${defaultLocaleCookieName}=es;path=/`;
    _reload({ locale: 'es' });
    expect(fetch).not.toHaveBeenCalled();
    expectSync({ refresh: 1 });
  });

  it.each(['', 'true', 'false'])(
    'asks middleware for the switch path despite a stale routing flag (%s)',
    async (flag) => {
      document.cookie = flag
        ? `${ROUTING_COOKIE}=${flag};path=/`
        : `${ROUTING_COOKIE}=;max-age=0;path=/`;
      stubPathname('/fr/about');
      stubI18nConfig({ determineLocale: () => 'fr' });
      const replace = vi.fn();
      vi.stubGlobal('location', {
        href: 'https://example.test/docs/fr/about',
        pathname: '/docs/fr/about',
        replace,
      });
      vi.stubEnv('_GENERALTRANSLATION_PATH_REGEX', '^/(fr|es)/about');
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(null, {
            status: 204,
            headers: { [switchPathHeader]: '/docs/es/about' },
          })
        )
      );
      const { _reload } = await mount({ locale: 'fr' }, true, true);
      document.cookie = `${defaultLocaleCookieName}=es;path=/`;
      await act(async () => _reload({ locale: 'es' }));
      expect(replace).toHaveBeenCalledWith(
        'https://example.test/docs/es/about'
      );
    }
  );

  it.each([true, false])(
    'checks cookie-free navigation against localeRouting: %s',
    async (localeRouting) => {
      vi.stubEnv(
        '_GENERALTRANSLATION_MIDDLEWARE_CONFIG',
        JSON.stringify({ localeRouting })
      );
      stubPathname('/about');
      stubI18nConfig({
        determineLocale: ([locale]: string[]) =>
          locale === 'fr' || locale === 'en-GB' ? locale : undefined,
      });
      const { Client_GTProvider } = await import('../client-boundary');
      const { GTCookies } = await import('../../provider/GTCookies');
      const root = createRoot(document.createElement('div'));
      roots.push(root);
      const render = () =>
        act(async () =>
          root.render(
            <GTCookies enabled={false}>
              <Client_GTProvider
                supportsLocaleRefresh
                locale='fr'
                translations={{}}
              >
                content
              </Client_GTProvider>
            </GTCookies>
          )
        );
      const read = vi.spyOn(document, 'cookie', 'get');
      const write = vi.spyOn(document, 'cookie', 'set');
      try {
        await render();
        stubPathname('/pricing');
        await render();
        stubPathname('/fr/nested');
        await render();
        expectSync({});
        stubPathname('/en-GB/nested');
        await render();
        await render();
        expectSync({ refresh: localeRouting ? 1 : 0 });
        stubPathname('/about');
        await render();
        expectSync({ refresh: localeRouting ? 2 : 0 });
        stubPathname('/uk');
        await render();
        await render();
        expectSync({ refresh: localeRouting ? 3 : 0 });
        stubPathname('/uk/other');
        await render();
        expectSync({ refresh: localeRouting ? 3 : 0 });
        stubPathname('/nested');
        await render();
        expectSync({ refresh: localeRouting ? 4 : 0 });
        expect(read).not.toHaveBeenCalled();
        expect(write).not.toHaveBeenCalled();
      } finally {
        write.mockRestore();
        read.mockRestore();
      }
    }
  );

  it('shares the policy across module copies through mount, grant and revocation', async () => {
    const { GTCookies } = await import('../../provider/GTCookies');
    vi.resetModules();
    const { Client_GTProvider } = await import('../client-boundary');
    const root = createRoot(document.createElement('div'));
    roots.push(root);
    stubPathname('/fr/about');
    const replace = vi.fn();
    vi.stubGlobal('location', {
      href: 'https://example.test/fr/about?tab=1#intro',
      pathname: '/fr/about',
      replace,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(null, {
          status: 204,
          headers: { [switchPathHeader]: '/es/about' },
        })
      )
    );
    const render = (enabled: boolean) =>
      act(async () =>
        root.render(
          <GTCookies enabled={enabled}>
            <GTCookies enabled>
              <Client_GTProvider
                supportsLocaleRefresh
                locale='fr'
                translations={{}}
              >
                content
              </Client_GTProvider>
            </GTCookies>
          </GTCookies>
        )
      );
    const read = vi.spyOn(document, 'cookie', 'get');
    const write = vi.spyOn(document, 'cookie', 'set');
    try {
      await render(false);
      const props = mockGTProvider.mock.calls.at(
        -1
      )![0] as unknown as ProviderProps;
      expect(props).toMatchObject({ _cookiesEnabled: false });
      await act(async () => props._reload({ locale: 'es' }));
      expect(replace).toHaveBeenCalledWith(
        'https://example.test/es/about?tab=1#intro'
      );
      expect(read).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();

      await render(true);
      expect(write).toHaveBeenCalledWith(
        'generaltranslation.referrer-locale=fr;path=/'
      );
      read.mockClear();
      write.mockClear();
      await render(false);
      vi.stubEnv('_GENERALTRANSLATION_COOKIES', 'false');
      await render(true);
      expect(read).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
    } finally {
      write.mockRestore();
      read.mockRestore();
    }
  });

  it.each([false, true])(
    'uses the version fallback for condition updates (supported: %s)',
    async (supportsLocaleRefresh) => {
      vi.stubEnv('_GENERALTRANSLATION_PATH_REGEX', EVERY_PATH);
      stubPathname('/fr-FR');
      mockGetI18nConfig.mockReturnValue({
        determineLocale: ([locale]: string[]) => locale,
        getDefaultLocale: () => 'en-US',
        getLocaleCookieName: () => defaultLocaleCookieName,
        getLocales: () => ['en-US', 'fr-FR', 'de-DE'],
      });
      const conditions = { locale: 'fr-FR' };
      const sync = supportsLocaleRefresh ? 'refresh' : 'reload';

      const providerProps = await mount(conditions, supportsLocaleRefresh);

      expect(providerProps).not.toHaveProperty('supportsLocaleRefresh');
      expect(providerProps).toMatchObject(conditions);
      // The client cannot know whether middleware will accept or reject German.
      document.cookie = `${defaultLocaleCookieName}=de-DE;path=/`;
      providerProps._reload({ ...conditions, locale: 'de-DE' });
      expect(fetch).not.toHaveBeenCalled();
      expectSync({ [sync]: 1 });
    }
  );

  it.each([false, true])(
    'does not reload the configured default locale after remounts (GT services: %s)',
    async (gtServicesEnabled) => {
      vi.stubEnv('_GENERALTRANSLATION_PATH_REGEX', EVERY_PATH);
      mockPathname.mockReturnValue('/pricing');
      const { I18nConfig } = await import('gt-i18n/internal');
      const config = new I18nConfig({
        defaultLocale: 'en-us',
        locales: ['en-us', 'fr'],
        projectId: gtServicesEnabled ? 'locale-comparison-test' : undefined,
        runtimeUrl: gtServicesEnabled ? undefined : null,
        cacheUrl: gtServicesEnabled ? undefined : null,
      });
      expect(config.isGTServicesEnabled()).toBe(gtServicesEnabled);
      mockGetI18nConfig.mockReturnValue(config);

      for (let mounts = 0; mounts < 3; mounts++) {
        // Middleware restores this cookie on every document request.
        document.cookie = `${ROUTING_COOKIE}=true;path=/`;
        await mount({ locale: 'en-us' });
        await unmountAll();
      }

      expectSync({});
      expect(document.cookie).toContain(`${ROUTING_COOKIE}=true`);
    }
  );

  it.each([false, true])(
    'reconciles differing path/provider locales (refresh supported: %s)',
    async (supportsLocaleRefresh) => {
      vi.stubEnv('_GENERALTRANSLATION_PATH_REGEX', EVERY_PATH);
      mockPathname.mockReturnValue('/pricing');
      const { I18nConfig } = await import('gt-i18n/internal');
      mockGetI18nConfig.mockReturnValue(
        new I18nConfig({
          defaultLocale: 'en',
          locales: ['en', 'en-GB'],
          runtimeUrl: null,
          cacheUrl: null,
        })
      );

      await mount({ locale: 'en-GB' }, supportsLocaleRefresh);

      expectSync({ [supportsLocaleRefresh ? 'refresh' : 'reload']: 1 });
    }
  );

  it('does not refresh excluded paths when the routing cookie is stale', async () => {
    await mount({ locale: 'en-GB' });

    expect(mockGetI18nConfig).toHaveBeenCalled();
    expectSync({});
  });

  const firstCandidate = ([locale]: string[]) => locale;
  it.each([
    {
      name: 'reloads the browser page when switching to the default locale',
      pathname: '/pt-BR',
      locale: 'pt-BR',
      config: {
        determineLocale: firstCandidate,
        getLocales: () => ['en', 'pt-BR'],
      },
      expected: { reload: 1 },
    },
    {
      name: 'refreshes when reselecting the default locale on an unprefixed path',
      pathname: '/dashboard',
      locale: 'en',
      config: {
        determineLocale: (locales: string[]) =>
          locales.find((locale) => ['en', 'fr'].includes(locale)),
        getLocales: () => ['en', 'fr'],
      },
      expected: { refresh: 1 },
    },
    {
      name: 'reloads when an explicit locale prefix aliases the default locale',
      pathname: '/en-US/dashboard',
      locale: 'en',
      config: {
        determineLocale: firstCandidate,
        getLocales: () => ['en', 'fr'],
        resolveAliasLocale: (locale: string) =>
          locale === 'en-US' ? 'en' : locale,
      },
      expected: { reload: 1 },
    },
    {
      name: 'refreshes server content on excluded paths',
      pathRegex: '^/(?!fr/favicon\\.ico(?:/|$)).*',
      pathname: '/fr/favicon.ico',
      locale: 'fr',
      config: { getLocales: () => ['en', 'fr'] },
      expected: { refresh: 1 },
    },
    {
      name: 'refreshes server content without locale routing',
      routingCookie: false,
      locale: 'fr',
      expected: { refresh: 1 },
    },
  ])(
    '$name',
    async ({
      pathRegex = EVERY_PATH,
      pathname,
      locale,
      config,
      routingCookie = true,
      expected,
    }) => {
      if (pathname) {
        vi.stubEnv('_GENERALTRANSLATION_PATH_REGEX', pathRegex);
        stubPathname(pathname);
      }
      if (!routingCookie) {
        document.cookie = `${ROUTING_COOKIE}=;max-age=0;path=/`;
      }
      stubI18nConfig(config);

      const { _reload } = await mount({ locale });
      document.cookie = `${defaultLocaleCookieName}=en;path=/`;
      _reload({ locale: 'en' });

      expectSync(expected);
    }
  );

  describe('with the cookie names given to withGTConfig()', () => {
    beforeEach(() => {
      vi.stubEnv(
        '_GENERALTRANSLATION_LOCALE_ROUTING_ENABLED_COOKIE_NAME',
        CUSTOM_ROUTING_COOKIE
      );
      vi.stubEnv(
        '_GENERALTRANSLATION_REFERRER_LOCALE_COOKIE_NAME',
        CUSTOM_REFERRER_COOKIE
      );
      vi.stubEnv('_GENERALTRANSLATION_PATH_REGEX', EVERY_PATH);
      document.cookie = `${ROUTING_COOKIE}=;max-age=0;path=/`;
      document.cookie = `${CUSTOM_ROUTING_COOKIE}=true;path=/`;
      stubPathname('/pt-BR');
      stubI18nConfig({
        determineLocale: firstCandidate,
        getLocales: () => ['en', 'pt-BR'],
      });
    });

    it('writes the referrer cookie and reads the routing cookie', async () => {
      const { _reload } = await mount({ locale: 'pt-BR' });
      document.cookie = `${defaultLocaleCookieName}=en;path=/`;
      _reload({ locale: 'en' });

      expect(document.cookie).toContain(`${CUSTOM_REFERRER_COOKIE}=pt-BR`);
      expectSync({ reload: 1 });
    });

    it('clears the routing cookie when the path and provider locales differ', async () => {
      await mount({ locale: 'en' });

      expect(document.cookie).not.toContain(`${CUSTOM_ROUTING_COOKIE}=true`);
      expectSync({ reload: 1 });
    });
  });
});
