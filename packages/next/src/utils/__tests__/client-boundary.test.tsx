// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockGetI18nConfig,
  mockGTProvider,
  mockInitializeGTClient,
  mockPathname,
  mockRefreshServerComponents,
  mockReloadBrowserPage,
  mockUseSeededTranslations,
} = vi.hoisted(() => ({
  mockGetI18nConfig: vi.fn(),
  mockGTProvider: vi.fn(
    ({ children }: { children?: React.ReactNode }) => children
  ),
  mockInitializeGTClient: vi.fn(),
  mockPathname: vi.fn(),
  mockRefreshServerComponents: vi.fn(),
  mockReloadBrowserPage: vi.fn(),
  mockUseSeededTranslations: vi.fn((translations: object) => ({
    ...translations,
    seeded: true,
  })),
}));

vi.mock('gt-i18n/internal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('gt-i18n/internal')>()),
  getI18nConfig: mockGetI18nConfig,
}));

vi.mock('gt-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('gt-react')>()),
  GTProvider: mockGTProvider,
  LocaleSelector: () => null,
}));

vi.mock('@generaltranslation/react-core/components', () => ({
  useSeededTranslations: mockUseSeededTranslations,
}));

vi.mock('gt-react/compat', () => ({
  GTProvider: mockGTProvider,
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
  vi.stubGlobal('location', { pathname, reload: mockReloadBrowserPage });
}

function stubI18nConfig(overrides: Record<string, unknown> = {}) {
  mockGetI18nConfig.mockReturnValue({
    determineLocale: vi.fn(),
    getDefaultLocale: () => 'en',
    getLocales: () => ['en', 'en-GB', 'fr'],
    isGTServicesEnabled: () => false,
    resolveAliasLocale: (locale: string) => locale,
    standardizeLocale: (locale: string) => locale,
    ...overrides,
  });
}

/**
 * Mounts the provider from a freshly loaded module (pathRegex is compiled
 * at module load) and returns the props it passed to gt-react's GTProvider.
 */
async function mount(conditions: Conditions, supportsLocaleRefresh = true) {
  const { Client_GTProvider } = await import('../client-boundary');
  const root = createRoot(document.createElement('div'));
  roots.push(root);
  await act(async () =>
    root.render(
      <Client_GTProvider
        supportsLocaleRefresh={supportsLocaleRefresh}
        {...conditions}
        translations={{}}
      >
        content
      </Client_GTProvider>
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
}

describe('Client_GTProvider', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    // By default the current path is excluded from locale routing.
    stubPathname('/uk');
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
      CUSTOM_ROUTING_COOKIE,
      CUSTOM_REFERRER_COOKIE,
    ]) {
      document.cookie = `${name}=;max-age=0;path=/`;
    }
    vi.unstubAllGlobals();
    globalThis.IS_REACT_ACT_ENVIRONMENT = false;
  });

  it.each([false, true])(
    'uses the version fallback for condition updates (supported: %s)',
    async (supportsLocaleRefresh) => {
      vi.stubEnv('_GENERALTRANSLATION_PATH_REGEX', EVERY_PATH);
      stubPathname('/fr-FR');
      mockGetI18nConfig.mockReturnValue({
        determineLocale: ([locale]: string[]) => locale,
        getDefaultLocale: () => 'en-US',
        getLocales: () => ['en-US', 'fr-FR', 'de-DE'],
      });
      const conditions = { locale: 'fr-FR' };
      const sync = supportsLocaleRefresh ? 'refresh' : 'reload';

      const providerProps = await mount(conditions, supportsLocaleRefresh);

      expect(providerProps).not.toHaveProperty('supportsLocaleRefresh');
      expect(providerProps).toMatchObject(conditions);
      // The client cannot know whether middleware will accept or reject German.
      providerProps._reload({ ...conditions, locale: 'de-DE' });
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

  it.each([
    ['GTProvider', () => import('../client-boundary'), 'true', true],
    [
      'the /compat GTProvider',
      () => import('../../compat/client-boundary'),
      'true',
      true,
    ],
    ['GTProvider', () => import('../client-boundary'), 'false', false],
  ])(
    'passes %s the translations of the seeds above it only when the build splits translations (%#)',
    async (_name, load, split, seeded) => {
      vi.stubEnv('_GENERALTRANSLATION_SPLIT_TRANSLATIONS', split);
      const { Client_GTProvider } = await load();
      const translations = { fr: { root: 'Racine' } };
      const root = createRoot(document.createElement('div'));
      roots.push(root);
      await act(async () =>
        root.render(
          <Client_GTProvider
            supportsLocaleRefresh
            locale='fr'
            translations={translations}
          />
        )
      );

      expect(mockGTProvider.mock.calls.at(-1)![0].translations).toEqual(
        seeded ? { ...translations, seeded: true } : translations
      );
    }
  );

  it.each([
    ['the browser entry', () => import('../../index.client'), 'true', true],
    ['the server entry', () => import('../../index.server'), 'true', true],
    ['the browser entry', () => import('../../index.client'), 'false', false],
  ])(
    'passes the GTProvider of %s the translations of the seeds above it only when the build splits translations (%#)',
    async (_name, load, split, seeded) => {
      vi.stubEnv('_GENERALTRANSLATION_SPLIT_TRANSLATIONS', split);
      const { GTProvider } = await load();
      const translations = { fr: { own: 'Propre' } };
      const root = createRoot(document.createElement('div'));
      roots.push(root);
      await act(async () =>
        root.render(<GTProvider locale='fr' translations={translations} />)
      );

      expect(mockGTProvider.mock.calls.at(-1)![0].translations).toEqual(
        seeded ? { ...translations, seeded: true } : translations
      );
    }
  );

  it('leaves a GTProvider without translations to load its own', async () => {
    vi.stubEnv('_GENERALTRANSLATION_SPLIT_TRANSLATIONS', 'true');
    const { GTProvider } = await import('../../index.client');
    const root = createRoot(document.createElement('div'));
    roots.push(root);
    await act(async () => root.render(<GTProvider locale='fr' />));

    expect(mockGTProvider.mock.calls.at(-1)![0]).not.toHaveProperty(
      'translations'
    );
  });

  it('does not refresh excluded paths when the routing cookie is stale', async () => {
    await mount({ locale: 'en-GB' });

    expect(mockGetI18nConfig).toHaveBeenCalled();
    expectSync({});
  });

  // Each case selects the default locale through the provider's _reload().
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
      // The default excluded /uk path, but without the routing cookie.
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
