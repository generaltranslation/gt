import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';
import {
  getI18nConfig,
  getReactI18nCache,
  getTranslationsSnapshot,
  ReactI18nCache,
} from '@generaltranslation/react-core/pure';
import {
  isDevHotReloadEnabled,
  isI18nConfigInitialized,
} from 'gt-i18n/internal';
import { initializeGT } from '../initGT';
import { initializeGTClient } from '../initGT.client';
import { initializeGTServer } from '../initGT.server';
import {
  getAsyncConditionStore,
  isAsyncConditionStoreInitialized,
} from '../../condition-store/AsyncConditionStore';
import { getParams } from '../shared';
import type { SegmentTranslations } from '../loadSegmentTranslations';
import { getServerI18nCache, ServerI18nCache } from '../ServerI18nCache';
import { withGTConfig } from '../../config';
import { GTSegment } from '../../provider/GTSegment';
import { registerLocale } from '../../request/registerLocale';
import { Client_GTSegment } from '../../utils/client-boundary';

vi.mock('server-only', () => ({}));

type TestGlobal = typeof globalThis & {
  __generaltranslation?: {
    i18n?: Record<string, unknown>;
    [key: string]: unknown;
  };
};

function resetI18nGlobals() {
  const globalObj = globalThis as TestGlobal;
  if (globalObj.__generaltranslation?.i18n) {
    Reflect.deleteProperty(globalObj.__generaltranslation.i18n, 'i18nConfig');
    Reflect.deleteProperty(globalObj.__generaltranslation.i18n, 'i18nCache');
    Reflect.deleteProperty(
      globalObj.__generaltranslation.i18n,
      'conditionStore'
    );
  }
}

describe('initializeGT', () => {
  beforeEach(() => {
    resetI18nGlobals();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetI18nGlobals();
  });

  it('enables server development hot reload with GT_PROJECT_ID and GT_API_KEY', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('GT_PROJECT_ID', 'project-id');
    vi.stubEnv('GT_API_KEY', 'gtx-development-key');
    vi.stubEnv(
      'NEXT_PUBLIC_GENERALTRANSLATION_I18N_CONFIG_PARAMS',
      JSON.stringify({
        defaultLocale: 'en',
        locales: ['en', 'fr'],
      })
    );

    expect(getParams()!.i18nCacheParams).toMatchObject({
      projectId: 'project-id',
      apiKey: 'gtx-development-key',
    });
    initializeGTServer();

    expect(getReactI18nCache()).toBeInstanceOf(ReactI18nCache);
    expect(isDevHotReloadEnabled(getI18nConfig())).toBe(true);
  });

  // Every gt-next entry module initializes GT when it is imported.
  it.each([
    ['initializeGT', initializeGT],
    ['initializeGTServer', initializeGTServer],
    ['initializeGTClient', initializeGTClient],
  ])(
    '%s keeps the config and cache a first call set up',
    (_name, initialize) => {
      const params = {
        i18nConfigParams: {
          defaultLocale: 'en',
          locales: ['en', 'fr'],
        },
        i18nCacheParams: {},
      };

      initialize(params);
      const config = getI18nConfig();
      const cache = getReactI18nCache();
      expect(cache).toBeInstanceOf(ReactI18nCache);

      initialize(params);

      expect(getI18nConfig()).toBe(config);
      expect(getReactI18nCache()).toBe(cache);
    }
  );

  it.each(['index.server', 'index.rsc', 'server'] as const)(
    'shares the cache and reads generated segments when %s loads first',
    async (first) => {
      vi.resetModules();
      const config = withGTConfig(
        { distDir: 'src/setup/__tests__/fixtures' },
        { defaultLocale: 'en', locales: ['en', 'fr', 'de'] }
      );
      vi.stubEnv('NEXT_RUNTIME', 'nodejs');
      for (const [key, value] of Object.entries(config.env!))
        vi.stubEnv(key, value);

      const entries = {
        'index.server': () => import('../../index.server'),
        'index.rsc': () => import('../../index.rsc'),
        server: () => import('../../server'),
      };
      await entries[first]();
      const cache = getServerI18nCache();
      expect(isAsyncConditionStoreInitialized()).toBe(first !== 'index.server');
      const { registerLocale } = await entries.server();
      const { GTSegment } = await entries['index.rsc']();
      await entries['index.server']();
      expect(getReactI18nCache()).toBe(cache);
      registerLocale('fr');
      const cart = await GTSegment({ _experimentalSegmentId: 'cart' });
      expect(cart.props.translations).toEqual({ cart: 'Panier' });
      const shared = await GTSegment({ _experimentalSegmentId: 'HOISTED' });
      expect(shared.props.translations).toEqual({ heading: 'Bienvenue' });
    }
  );

  it('shares one segment file load per locale across concurrent and later lookups', async () => {
    const fr = {
      cart: { cart: 'Panier', shared: 'Aide' },
      home: { shared: 'Aide' },
      HOISTED: { heading: 'Bienvenue' },
    };
    const loadSegmentTranslations = vi.fn(async (locale: string) =>
      locale === 'fr' ? fr : { cart: { cart: 'Warenkorb' } }
    );
    const loadTranslations = vi.fn();
    initializeGTServer({
      i18nConfigParams: { defaultLocale: 'en', locales: ['en', 'fr', 'de'] },
      i18nCacheParams: { loadTranslations, loadSegmentTranslations },
    });
    const cache = getServerI18nCache();
    registerLocale('fr');
    const explicit = await GTSegment({
      _experimentalSegmentId: 'cart',
      translations: {},
    });
    expect(explicit.props.translations).toEqual({});
    expect(loadSegmentTranslations).not.toHaveBeenCalled();
    const [cart, home, german] = await Promise.all([
      cache.getSegmentTranslations('fr', 'cart'),
      cache.getSegmentTranslations('fr', 'home'),
      cache.getSegmentTranslations('de', 'cart'),
    ]);
    expect(cart).toBe(fr.cart);
    expect(home).toBe(fr.home);
    expect(german).toEqual({ cart: 'Warenkorb' });
    expect(await cache.getSegmentTranslations('fr', 'HOISTED')).toBe(
      fr.HOISTED
    );
    expect(await cache.getSegmentTranslations('fr', 'constructor')).toEqual({});
    expect(await cache.getSegmentTranslations('de', 'HOISTED')).toEqual({});
    expect(loadSegmentTranslations.mock.calls).toEqual([['fr'], ['de']]);
    expect(loadTranslations).not.toHaveBeenCalled();
  });

  it.each<SegmentTranslations>([{}, { HOISTED: {}, cart: {} }])(
    'retries a failed load and treats %j as authoritative',
    async (segments) => {
      const loadSegmentTranslations = vi
        .fn(async () => segments)
        .mockRejectedValueOnce(new Error('failed'));
      const loadTranslations = vi.fn();
      initializeGTServer({
        i18nConfigParams: { defaultLocale: 'en', locales: ['en', 'fr'] },
        i18nCacheParams: { loadTranslations, loadSegmentTranslations },
      });
      const cache = getServerI18nCache();
      await expect(
        cache.getSegmentTranslations('fr', 'HOISTED')
      ).rejects.toThrow('failed');
      expect(await cache.getSegmentTranslations('fr', 'HOISTED')).toEqual({});
      expect(loadTranslations).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['nodejs', 'de'],
    ['edge', 'fr'],
  ] as const)(
    'falls back to the full locale on %s when no file is available for %s',
    async (runtime, locale) => {
      vi.stubEnv('NEXT_RUNTIME', runtime);
      vi.stubEnv(
        '_GENERALTRANSLATION_DIST_DIR',
        'src/setup/__tests__/fixtures'
      );
      const loadTranslations = vi.fn(async () => ({ hash: 'Full' }));
      initializeGTServer({
        i18nConfigParams: { defaultLocale: 'en', locales: ['en', 'fr', 'de'] },
        i18nCacheParams: { loadTranslations },
      });
      const cache = getServerI18nCache();
      expect(await cache.getSegmentTranslations(locale, 'HOISTED')).toEqual({
        hash: 'Full',
      });
      expect(loadTranslations.mock.calls).toEqual([[locale]]);
    }
  );

  it.each(['{', 'null', '[]', '{"HOISTED":[]}', '{"cart":null}', 'directory'])(
    'falls back once for an invalid or unreadable segment file (%s)',
    async (input) => {
      const distDir = mkdtempSync(join(tmpdir(), 'gt-segments-'));
      onTestFinished(() => rmSync(distDir, { recursive: true, force: true }));
      mkdirSync(join(distDir, 'server'));
      const file = join(distDir, 'server', 'segments.fr.json');
      if (input === 'directory') mkdirSync(file);
      else writeFileSync(file, input);
      vi.stubEnv('NEXT_RUNTIME', 'nodejs');
      vi.stubEnv('_GENERALTRANSLATION_DIST_DIR', distDir);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      initializeGTServer({
        i18nConfigParams: { defaultLocale: 'en', locales: ['en', 'fr'] },
        i18nCacheParams: { loadTranslations: async () => ({ hash: 'Salut' }) },
      });
      const cache = getServerI18nCache();
      expect(await cache.getSegmentTranslations('fr', 'cart')).toEqual({});
      expect(await cache.getSegmentTranslations('fr', 'HOISTED')).toEqual({
        hash: 'Salut',
      });
      expect(warn.mock.calls).toEqual([[expect.stringContaining(file)]]);
    }
  );

  it('shares a fallback snapshot only across HOISTED lookups for the same locale', async () => {
    const loadTranslations = vi.fn(async (locale: string) => ({
      hash: locale,
    }));
    const loadSegmentTranslations = vi.fn(async () => undefined);
    initializeGTServer({
      i18nConfigParams: { defaultLocale: 'en', locales: ['en', 'fr', 'de'] },
      i18nCacheParams: { loadTranslations, loadSegmentTranslations },
    });

    registerLocale('fr');
    const route = await GTSegment({ _experimentalSegmentId: 'cart' });
    expect(route.props.translations).toEqual({});
    const explicit = await GTSegment({
      _experimentalSegmentId: 'HOISTED',
      translations: {},
    });
    expect(explicit.props.translations).toEqual({});
    expect(loadTranslations).not.toHaveBeenCalled();

    const cache = getServerI18nCache();
    const [shared, concurrent, german] = await Promise.all([
      GTSegment({ _experimentalSegmentId: 'HOISTED' }),
      cache.getSegmentTranslations('fr', 'HOISTED'),
      cache.getSegmentTranslations('de', 'HOISTED'),
    ]);
    expect(shared.props.translations).toEqual({ hash: 'fr' });
    expect(concurrent).toBe(shared.props.translations);
    expect(german).toEqual({ hash: 'de' });
    expect(await cache.getSegmentTranslations('fr', 'HOISTED')).toBe(
      concurrent
    );
    expect(loadSegmentTranslations.mock.calls).toEqual([['fr'], ['de']]);
    expect(loadTranslations).toHaveBeenCalledTimes(2);
  });

  it('retries failed and expired fallback loads', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const loadTranslations = vi
      .fn(async () => ({ hash: 'Bonsoir' }))
      .mockRejectedValueOnce(new Error('failed'))
      .mockResolvedValueOnce({ hash: 'Salut' });
    initializeGTServer({
      i18nConfigParams: { defaultLocale: 'en', locales: ['en', 'fr'] },
      i18nCacheParams: {
        loadTranslations,
        cacheExpiryTime: 100,
        loadSegmentTranslations: async () => undefined,
      },
    });
    const cache = getServerI18nCache();
    const shared = () => cache.getSegmentTranslations('fr', 'HOISTED');
    await expect(shared()).rejects.toThrow('failed');
    expect(await shared()).toEqual({ hash: 'Salut' });
    vi.advanceTimersByTime(101);
    expect(await shared()).toEqual({ hash: 'Bonsoir' });
  });

  it.each(['en', 'en-US'])(
    'keeps the %s boundary without loading translations',
    async (locale) => {
      const loadTranslations = vi.fn();
      const loadSegmentTranslations = vi.fn();
      initializeGTServer({
        i18nConfigParams: { defaultLocale: 'en', locales: ['en', 'en-US'] },
        i18nCacheParams: { loadTranslations, loadSegmentTranslations },
      });
      registerLocale(locale);
      const source = await GTSegment({
        _experimentalSegmentId: 'HOISTED',
        children: 'content',
      });
      expect(source.type).toBe(Client_GTSegment);
      expect(source.props).toEqual({
        locale,
        translations: {},
        children: 'content',
      });
      expect(loadTranslations).not.toHaveBeenCalled();
      expect(loadSegmentTranslations).not.toHaveBeenCalled();
    }
  );

  it('sets up nothing outside a withGTConfig() build', () => {
    expect(getParams()).toBeUndefined();

    initializeGT();
    initializeGTClient();
    initializeGTServer();

    expect(isI18nConfigInitialized()).toBe(false);
    expect(getAsyncConditionStore()).toBeDefined();
  });

  it('initializeGTServer keeps the condition store a first call set up', () => {
    initializeGTServer();
    const conditionStore = getAsyncConditionStore();

    initializeGTServer();

    expect(getAsyncConditionStore()).toBe(conditionStore);
  });

  it('initializes the React Core config singleton', () => {
    initializeGT({
      i18nConfigParams: {
        defaultLocale: 'en',
        locales: ['en', 'fr'],
        localeCookieName: 'custom-locale',
      },
      i18nCacheParams: {},
    });

    expect(getI18nConfig().getLocaleCookieName()).toBe('custom-locale');
  });
});

describe('initializeGTClient', () => {
  afterEach(() => vi.unstubAllEnvs());

  beforeEach(() => {
    resetI18nGlobals();
    vi.restoreAllMocks();
  });

  it('uses the client-safe ReactI18nCache', () => {
    initializeGTClient({
      i18nConfigParams: {
        defaultLocale: 'en',
        locales: ['en', 'fr'],
      },
      i18nCacheParams: {},
    });

    const cache = getReactI18nCache();
    expect(cache).toBeInstanceOf(ReactI18nCache);
    expect(cache).not.toBeInstanceOf(ServerI18nCache);
    expect(() => getServerI18nCache()).toThrow(/does not support GTSegment/);
  });

  it('loads translations snapshots without a cache in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const loadTranslations = vi.fn(async () => ({ hash: 'Bonjour' }));
    initializeGTClient({
      i18nConfigParams: { defaultLocale: 'en', locales: ['en', 'fr'] },
      i18nCacheParams: { loadTranslations },
    });

    await expect(getTranslationsSnapshot('fr')).resolves.toEqual({
      fr: { hash: 'Bonjour' },
    });
    expect(() => getReactI18nCache()).toThrow();
  });
});

let savedEnv: NodeJS.ProcessEnv;

function setConfigEnv() {
  process.env.NEXT_PUBLIC_GENERALTRANSLATION_I18N_CONFIG_PARAMS =
    JSON.stringify({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      timeZone: 'Asia/Tokyo',
      localeMatcher: 'lookup',
      runtimeUrl: 'https://runtime.example.com',
      cacheUrl: 'https://cache.example.com',
      renderSettings: { timeout: 123 },
      headersAndCookies: {
        localeCookieName: 'custom-locale',
      },
      maxConcurrentRequests: 1,
      maxBatchSize: 2,
      batchInterval: 3,
      cacheExpiryTime: 12345,
      _versionId: 'version-id',
    });
}

function updateClientConfig(config: Record<string, unknown>) {
  process.env.NEXT_PUBLIC_GENERALTRANSLATION_I18N_CONFIG_PARAMS =
    JSON.stringify({
      ...JSON.parse(
        process.env.NEXT_PUBLIC_GENERALTRANSLATION_I18N_CONFIG_PARAMS || '{}'
      ),
      ...config,
    });
}

describe('getParams', () => {
  beforeEach(() => {
    savedEnv = { ...process.env };
    process.env = { NODE_ENV: 'test' };
    setConfigEnv();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    process.env = savedEnv;
  });

  it('reads runtime credentials directly from process.env', () => {
    vi.stubEnv('NODE_ENV', 'development');
    process.env.GT_PROJECT_ID = 'project-id';
    process.env.GT_API_KEY = 'api-key';

    const { i18nConfigParams, i18nCacheParams } = getParams()!;

    expect(i18nConfigParams).toMatchObject({
      localeMatcher: 'lookup',
      projectId: 'project-id',
      apiKey: 'api-key',
      cacheUrl: 'https://cache.example.com',
      timeZone: 'Asia/Tokyo',
      localeCookieName: 'custom-locale',
    });
    expect(i18nCacheParams).toMatchObject({
      projectId: 'project-id',
      apiKey: 'api-key',
      cacheExpiryTime: 12345,
    });
  });

  it('uses the project ID withGTConfig() serialized, then GT_PROJECT_ID', () => {
    vi.stubEnv('NODE_ENV', 'production');

    updateClientConfig({ projectId: 'config-project-id' });
    expect(getParams()!.i18nConfigParams.projectId).toBe('config-project-id');
    expect(getParams()!.i18nCacheParams.projectId).toBe('config-project-id');

    updateClientConfig({ projectId: undefined });
    process.env.GT_PROJECT_ID = 'env-project-id';
    expect(getParams()!.i18nConfigParams.projectId).toBe('env-project-id');
  });

  it.each(['production', 'test'] as const)(
    'passes GT_API_KEY to the server runtime when NODE_ENV is %s',
    (nodeEnv) => {
      vi.stubEnv('NODE_ENV', nodeEnv);
      process.env.GT_PROJECT_ID = 'project-id';
      process.env.GT_API_KEY = 'api-key';

      const { i18nConfigParams, i18nCacheParams } = getParams()!;

      expect(i18nConfigParams.apiKey).toBe('api-key');
      expect(i18nCacheParams.apiKey).toBe('api-key');
    }
  );

  it('lets the i18n cache choose the remote translation loader', () => {
    updateClientConfig({
      _disableDevHotReload: true,
      cacheExpiryTime: 0,
    });

    const { i18nConfigParams, i18nCacheParams } = getParams()!;

    expect(i18nConfigParams._disableDevHotReload).toBe(true);
    expect(i18nCacheParams.cacheExpiryTime).toBe(0);
    expect(i18nCacheParams._versionId).toBe('version-id');
    expect(i18nCacheParams.loadTranslations).toBeUndefined();
  });
});
