import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
import { getAsyncConditionStore } from '../../condition-store/AsyncConditionStore';
import { getParams } from '../shared';
import { getServerI18nCache } from '../ServerI18nCache';
import { GTSegment } from '../../provider/GTSegment';
import { registerLocale } from '../../request/registerLocale';
import { Client_GTSegment } from '../../utils/client-boundary';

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
        i18nCacheParams: {
          defaultLocale: 'en',
          locales: ['en', 'fr'],
        },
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

  it('selects segment translations from one cached catalog per locale', async () => {
    const loadTranslations = vi.fn(async (locale: string) => ({
      cart: locale === 'fr' ? 'Panier' : 'Warenkorb',
      home: 'Home',
      overlap: 'Both',
      shared: 'Shared',
      extra: 'Unassigned',
    }));
    initializeGTServer({
      i18nConfigParams: { defaultLocale: 'en', locales: ['en', 'fr', 'de'] },
      i18nCacheParams: {
        loadTranslations,
        segmentHashes: {
          HOISTED: ['shared'],
          cart: ['cart', 'overlap', 'shared', 'missing'],
          home: ['home', 'overlap'],
        },
      },
    });

    const cache = getServerI18nCache();
    registerLocale('fr');
    const cart = await GTSegment({
      _experimentalSegmentId: 'cart',
      children: 'content',
    });
    expect(cart.type).toBe(Client_GTSegment);
    expect(cart.props).toEqual({
      children: 'content',
      locale: 'fr',
      translations: { cart: 'Panier', overlap: 'Both' },
    });
    expect(await cache.getSegmentTranslations('fr', 'home')).toEqual({
      home: 'Home',
      overlap: 'Both',
    });
    expect(await cache.getSegmentTranslations('fr', 'HOISTED')).toEqual({
      shared: 'Shared',
      extra: 'Unassigned',
    });
    expect(await cache.getSegmentTranslations('fr', 'unknown')).toEqual({});
    expect(await cache.getSegmentTranslations('de', 'cart')).toEqual({
      cart: 'Warenkorb',
      overlap: 'Both',
    });
    expect(loadTranslations.mock.calls).toEqual([['fr'], ['de']]);
  });

  it('sends the full catalog only through HOISTED without a map and keeps the default locale boundary', async () => {
    const loadTranslations = vi.fn(async () => ({ hash: 'Salut' }));
    initializeGTServer({
      i18nConfigParams: { defaultLocale: 'en', locales: ['en', 'fr'] },
      i18nCacheParams: { loadTranslations },
    });

    registerLocale('fr');
    const route = await GTSegment({ _experimentalSegmentId: 'cart' });
    expect(route.props.translations).toEqual({});
    expect(loadTranslations).not.toHaveBeenCalled();
    const shared = await GTSegment({ _experimentalSegmentId: 'HOISTED' });
    expect(shared.props.translations).toEqual({ hash: 'Salut' });

    registerLocale('en');
    const source = await GTSegment({
      _experimentalSegmentId: 'HOISTED',
      children: 'content',
    });
    expect(source.type).toBe(Client_GTSegment);
    expect(source.props).toEqual({
      locale: 'en',
      translations: {},
      children: 'content',
    });
    expect(loadTranslations.mock.calls).toEqual([['fr']]);
  });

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
      i18nCacheParams: {
        defaultLocale: 'en',
        locales: ['en', 'fr'],
      },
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
    process.env = {};
    setConfigEnv();
  });

  afterEach(() => {
    process.env = savedEnv;
  });

  it('reads runtime credentials directly from process.env', () => {
    process.env.NODE_ENV = 'development';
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
    process.env.NODE_ENV = 'production';

    updateClientConfig({ projectId: 'config-project-id' });
    expect(getParams()!.i18nConfigParams.projectId).toBe('config-project-id');
    expect(getParams()!.i18nCacheParams.projectId).toBe('config-project-id');

    updateClientConfig({ projectId: undefined });
    process.env.GT_PROJECT_ID = 'env-project-id';
    expect(getParams()!.i18nConfigParams.projectId).toBe('env-project-id');
  });

  it.each(['production', 'test'])(
    'passes GT_API_KEY to the server runtime when NODE_ENV is %s',
    (nodeEnv) => {
      process.env.NODE_ENV = nodeEnv;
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
