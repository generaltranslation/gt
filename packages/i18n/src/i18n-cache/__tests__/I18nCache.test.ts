/**
 * Tests for the I18nCache PUBLIC boundary: its public methods plus the
 * protected onTranslationsCacheMiss hook.
 *
 * They lock in the behavior consumers rely on so the internals
 * (translations-manager, validation, loaders) can be restructured freely. Do
 * not import or mock i18n-cache internals here; the only stubbed boundaries
 * are global fetch, console, env, timers and GTRuntime.prototype.translateMany.
 */
import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  type MockInstance,
} from 'vitest';
import { GTRuntime } from 'generaltranslation/runtime';
import { defaultCacheUrl } from 'generaltranslation/internal';
import type { CustomMapping } from '@generaltranslation/format';
import { I18nCache } from '../I18nCache';
import type { TranslationsCacheMissEvent } from '../I18nCache';
import type { I18nCacheConstructorParams } from '../types';
import { initializeI18nConfig } from '../../i18n-config/singleton-operations';
import { hashContent } from '../../utils/hashContent';
import type { LookupOptions } from '../../translation-functions/types/options';

const message = 'Hello {name}!';
const lookupOptions: LookupOptions = {
  $format: 'ICU',
  $context: 'greeting',
};
const expectedHash = hashContent(message, lookupOptions);
const translatedString = 'Bonjour {name} !';
const icu: LookupOptions = { $format: 'ICU' };
const icuHash = (source: string) => hashContent(source, icu);
const invalidLocale = 'not a locale!!';

// Characterized defaults: locale caches expire after 60 seconds and runtime
// translation misses are batched for 50ms.
const DEFAULT_TTL = 60_000;
const BATCH_INTERVAL = 50;

const brandBritish: CustomMapping = {
  'brand-british': { code: 'en-GB', name: 'Brand British' },
};

type LocaleConfig = {
  defaultLocale?: string;
  locales?: string[];
  customMapping?: CustomMapping;
};

class TestI18nCache extends I18nCache {
  setTranslationsCacheMissListener(
    listener: (event: TranslationsCacheMissEvent) => void
  ) {
    this.onTranslationsCacheMiss = listener;
  }
}

function resetGTGlobals() {
  Reflect.deleteProperty(globalThis, '__generaltranslation');
}

function initConfig(
  overrides: Parameters<typeof initializeI18nConfig>[0] = {}
) {
  resetGTGlobals();
  initializeI18nConfig({
    defaultLocale: 'en',
    locales: ['en', 'fr', 'es'],
    // Runtime translation rejects without a project ID and an API key.
    projectId: 'test-project',
    apiKey: 'test-api-key',
    ...overrides,
  });
}

/** A cache whose loader serves the shared greeting, on a matching I18nConfig */
function createCache(
  overrides: I18nCacheConstructorParams & LocaleConfig = {}
) {
  const { defaultLocale, locales, customMapping, ...cacheOverrides } =
    overrides;
  initConfig({
    ...(defaultLocale && { defaultLocale }),
    ...(locales && { locales }),
    customMapping,
    ...(cacheOverrides.apiKey && { apiKey: cacheOverrides.apiKey }),
  });
  return new TestI18nCache({
    loadTranslations: vi
      .fn()
      .mockResolvedValue({ [expectedHash]: translatedString }),
    ...cacheOverrides,
  });
}

/** A successful translateMany response for the given hash → translation map */
function translated(translations: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(translations).map(([hash, translation]) => [
      hash,
      { success: true, translation },
    ])
  ) as never;
}

/** Flushes the runtime-translation batch timer, then hands back the lookup */
async function settle<T>(pending: Promise<T>): Promise<T> {
  // The caller asserts on the outcome once the batch has flushed.
  pending.catch(() => {});
  await vi.advanceTimersByTimeAsync(BATCH_INTERVAL);
  return pending;
}

/** Console calls whose first argument contains the given substring */
function callsContaining(spy: MockInstance, substring: string) {
  return spy.mock.calls.filter((call) => String(call[0]).includes(substring));
}

function mockFetchResponse(payload: unknown) {
  const fetchSpy = vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve(payload),
  });
  vi.stubGlobal('fetch', fetchSpy);
  return fetchSpy;
}

describe('I18nCache', () => {
  let translateMany: MockInstance<GTRuntime['translateMany']>;
  let warnSpy: MockInstance;
  let errorSpy: MockInstance;

  beforeEach(() => {
    initConfig();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    // Runtime translation never reaches the network; tests set the response.
    translateMany = vi
      .spyOn(GTRuntime.prototype, 'translateMany')
      .mockResolvedValue({} as never);
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    resetGTGlobals();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('constructor validation', () => {
    it('warns but does not throw when a custom runtimeUrl has no projectId or api keys', () => {
      expect(
        () =>
          new I18nCache({
            runtimeUrl: 'https://example.com/api',
            loadTranslations: async () => ({}),
          })
      ).not.toThrow();

      const warnings = callsContaining(warnSpy, 'I18nCache:');
      expect(warnings.length).toBe(2);
      expect(String(warnings[0][0])).toContain(
        'Runtime translation needs a projectId'
      );
      expect(String(warnings[1][0])).toContain(
        'Runtime translation needs an apiKey'
      );
    });

    it('emits no validation warnings or errors for valid configs', () => {
      new I18nCache({
        projectId: 'test-project',
        apiKey: 'test-api-key',
        loadTranslations: async () => ({}),
      });

      expect(callsContaining(warnSpy, 'I18nCache:').length).toBe(0);
      expect(callsContaining(errorSpy, 'I18nCache:').length).toBe(0);
    });
  });

  describe('translation loader routing', () => {
    it('uses a custom loadTranslations loader and never fetches', async () => {
      const fetchSpy = mockFetchResponse({});
      const loadTranslations = vi
        .fn()
        .mockResolvedValue({ hash1: 'Bonjour le monde !' });
      const cache = new I18nCache({
        projectId: 'test-project',
        loadTranslations,
      });

      const translations = await cache.loadTranslations('fr');

      expect(loadTranslations).toHaveBeenCalledWith('fr');
      expect(translations).toEqual({ hash1: 'Bonjour le monde !' });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it.each([
      ['the default GT cache URL', {}, `${defaultCacheUrl}/test-project/fr`],
      [
        'the _versionId segment and _branchId query',
        { _versionId: 'v123', _branchId: 'b9' },
        `${defaultCacheUrl}/test-project/fr/v123?branchId=b9`,
      ],
      [
        'a custom cacheUrl',
        { cacheUrl: 'https://cache.example.com' },
        'https://cache.example.com/test-project/fr',
      ],
    ])('fetches from %s when projectId is set', async (_name, params, url) => {
      const payload = { hash1: 'Bonjour le monde !' };
      const fetchSpy = mockFetchResponse(payload);
      const cache = new I18nCache({ projectId: 'test-project', ...params });

      expect(await cache.loadTranslations('fr')).toEqual(payload);
      expect(fetchSpy).toHaveBeenCalledExactlyOnceWith(url);
    });

    it.each(['en-gb', 'british'])(
      'requests the canonical locale from the remote store for %s',
      async (locale) => {
        const fetchSpy = mockFetchResponse({ hash: 'British translation' });
        const cache = createCache({
          defaultLocale: 'en-US',
          locales: ['en-US', locale],
          customMapping: { [locale]: { code: 'en-GB' } },
          loadTranslations: undefined,
          projectId: 'test-project',
          cacheUrl: 'https://example.com',
        });

        expect(await cache.loadTranslations(locale)).toEqual({
          hash: 'British translation',
        });
        expect(fetchSpy).toHaveBeenCalledExactlyOnceWith(
          'https://example.com/test-project/en-GB'
        );
      }
    );

    it.each([
      [
        'a custom cacheUrl has no projectId',
        { cacheUrl: 'https://cache.example.com' },
        'Loading translations from a remote store needs a projectId',
      ],
      [
        'no translation loader is configured',
        {},
        'No translation loader was found',
      ],
    ])('warns once and returns {} when %s', async (_name, params, warning) => {
      const fetchSpy = mockFetchResponse({});
      const cache = new I18nCache(params);

      // The warning is deferred until the loader is actually invoked, and two
      // different locales force two loader invocations.
      expect(warnSpy).not.toHaveBeenCalled();
      expect(await cache.loadTranslations('fr')).toEqual({});
      expect(await cache.loadTranslations('es')).toEqual({});

      expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining(warning)
      );
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('returns {} silently when cacheUrl is null', async () => {
      const fetchSpy = mockFetchResponse({});
      const cache = new I18nCache({ cacheUrl: null });

      expect(await cache.loadTranslations('fr')).toEqual({});

      expect(warnSpy).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('logs and returns {} when the remote fetch fails', async () => {
      // vitest runs as production for getRuntimeEnvironment(), so load errors
      // are logged and swallowed instead of thrown
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({ ok: false, status: 404 })
      );
      const cache = new I18nCache({ projectId: 'test-project' });

      expect(await cache.loadTranslations('fr')).toEqual({});

      expect(
        callsContaining(errorSpy, 'Failed to load translations')
      ).toHaveLength(1);
    });
  });

  describe('locale identity', () => {
    it('uses the requested locale string as the cache key without resolving it', async () => {
      const loadTranslations = vi
        .fn()
        .mockResolvedValue({ [expectedHash]: translatedString });
      const cache = createCache({
        loadTranslations,
        locales: ['en', 'fr-fr', 'brand-french'],
        customMapping: { 'brand-french': { code: 'fr', name: 'Brand French' } },
      });
      const canonicalize = vi.spyOn(Intl, 'getCanonicalLocales');
      try {
        await cache.loadTranslations('fr-FR');
        await cache.loadTranslations('fr-fr');
        await cache.loadTranslations('brand-french');
        const resolver = await cache.getLookupTranslation('fr-fr');
        expect(resolver(message, { ...lookupOptions, $locale: 'fr-fr' })).toBe(
          translatedString
        );
        expect(cache.lookupTranslation('fr-FR', message, lookupOptions)).toBe(
          translatedString
        );
        expect(canonicalize).not.toHaveBeenCalled();
      } finally {
        canonicalize.mockRestore();
      }
      expect(loadTranslations.mock.calls).toEqual([
        ['fr-FR'],
        ['fr-fr'],
        ['brand-french'],
      ]);
    });

    it.each([
      {
        name: 'requested dialect locale',
        locale: 'en-GB',
        translationLocale: 'en-GB',
      },
      {
        name: 'custom alias locale',
        locale: 'brand-british',
        translationLocale: 'brand-british',
        customMapping: brandBritish,
      },
    ])(
      'uses $name cache key when approved fallback is source-equivalent',
      async ({ locale, translationLocale, customMapping }) => {
        const translation = 'Hello there {name}!';
        const loadTranslations = vi
          .fn()
          .mockResolvedValue({ [expectedHash]: translation });
        const cache = createCache({
          defaultLocale: 'en-US',
          locales: ['en-US', 'en'],
          loadTranslations,
          customMapping,
        });

        const translations = await cache.loadTranslations(locale);

        expect(loadTranslations).toHaveBeenCalledExactlyOnceWith(
          translationLocale
        );
        expect(translations[expectedHash]).toBe(translation);
        expect(cache.lookupTranslation(locale, message, lookupOptions)).toBe(
          translation
        );
      }
    );

    it('lookupTranslation() selects the cache by positional locale, not options.$locale', async () => {
      // options.$locale does not redirect lookupTranslation(); the positional
      // locale argument alone decides which locale cache is read (and whether
      // the message is returned as-is for the default locale).
      const loadTranslations = vi.fn(async (locale: string) => ({
        [expectedHash]: locale === 'fr' ? translatedString : 'Hola {name}!',
      }));
      const cache = createCache({ loadTranslations });

      await cache.loadTranslations('fr');
      await cache.loadTranslations('es');

      expect(
        cache.lookupTranslation('fr', message, {
          ...lookupOptions,
          $locale: 'es',
        })
      ).toBe(translatedString);
      expect(
        cache.lookupTranslation('en', message, {
          ...lookupOptions,
          $locale: 'fr',
        })
      ).toBe(message);
    });
  });

  describe('translations', () => {
    it('lookupTranslation() returns undefined before load, translation after', async () => {
      const cache = createCache();

      expect(
        cache.lookupTranslation('fr', message, lookupOptions)
      ).toBeUndefined();

      await cache.loadTranslations('fr');

      expect(cache.lookupTranslation('fr', message, lookupOptions)).toBe(
        translatedString
      );
    });

    it('lookupTranslationWithFallback() loads and returns a translation without runtime translating', async () => {
      const cache = createCache();

      await expect(
        cache.lookupTranslationWithFallback('fr', message, lookupOptions)
      ).resolves.toBe(translatedString);
      expect(translateMany).not.toHaveBeenCalled();
    });

    it('updateTranslations() seeds a new locale for synchronous lookups', () => {
      const cache = createCache();

      expect(
        cache.lookupTranslation('es', message, lookupOptions)
      ).toBeUndefined();

      cache.updateTranslations({ es: { [expectedHash]: 'Hola {name}!' } });

      expect(cache.lookupTranslation('es', message, lookupOptions)).toBe(
        'Hola {name}!'
      );
    });

    it('updateTranslations() merges into an already-loaded locale', async () => {
      const otherMessage = 'Goodbye {name}!';
      const cache = createCache();

      await cache.loadTranslations('fr');
      cache.updateTranslations({
        fr: { [icuHash(otherMessage)]: 'Au revoir {name} !' },
      });

      // New hash added, previously loaded hash retained
      expect(cache.lookupTranslation('fr', otherMessage, icu)).toBe(
        'Au revoir {name} !'
      );
      expect(cache.lookupTranslation('fr', message, lookupOptions)).toBe(
        translatedString
      );

      // Updating the same hash overwrites the existing translation
      cache.updateTranslations({ fr: { [expectedHash]: 'Salut {name} !' } });
      expect(cache.lookupTranslation('fr', message, lookupOptions)).toBe(
        'Salut {name} !'
      );
    });

    it('replaces a full catalog without merging removed entries or losing runtime additions', async () => {
      const cache = createCache();
      const lookup = await cache.getLookupTranslation('fr');
      const extra = 'Runtime {name}';
      const hash = icuHash(extra);
      translateMany.mockResolvedValue(translated({ [hash]: 'Ajout' }));
      await settle(cache.lookupTranslationWithFallback('fr', extra, icu));

      cache.replaceTranslations('fr', {});
      expect(lookup(message, lookupOptions)).toBeUndefined();
      expect(lookup(extra, icu)).toBe('Ajout');
      expect(await cache.loadTranslations('fr')).toEqual({ [hash]: 'Ajout' });

      cache.replaceTranslations('fr', { [hash]: 'Publié' });
      expect(lookup(extra, icu)).toBe('Publié');
      cache.replaceTranslations('fr', {});
      expect(lookup(extra, icu)).toBeUndefined();
    });

    it('keeps an independent runtime request live across a snapshot load and replacement', async () => {
      const cache = createCache({ loadTranslations: async () => ({}) });
      cache.replaceTranslations('fr', { [expectedHash]: translatedString });
      const lookup = await cache.getLookupTranslation('fr');
      const extra = 'Runtime {name}';
      const hash = icuHash(extra);
      translateMany.mockResolvedValue(translated({ [hash]: 'Ajout' }));
      const pending = cache.lookupTranslationWithFallback('fr', extra, icu);
      await cache.ensureTranslations('fr');
      expect(cache.lookupTranslation('fr', message, lookupOptions)).toBe(
        translatedString
      );
      cache.replaceTranslations('fr', {});
      await settle(pending);

      expect(await cache.loadTranslations('fr')).toEqual({ [hash]: 'Ajout' });
      expect(lookup(message, lookupOptions)).toBeUndefined();
      expect(lookup(extra, icu)).toBe('Ajout');
    });

    it('updateTranslations() keeps runtime translations and reaches every lookup path', async () => {
      const [runtimeMessage, laterMessage, updatedMessage] = [
        'Runtime {name}',
        'Later {name}',
        'Updated {name}',
      ];
      translateMany.mockImplementation(async (sources) =>
        translated(
          Object.fromEntries(
            Object.keys(sources).map((hash) => [hash, `tx:${hash}`])
          )
        )
      );
      const cache = createCache();
      const savedLookup = await cache.getLookupTranslation('fr');
      await settle(
        cache.lookupTranslationWithFallback('fr', runtimeMessage, icu)
      );

      cache.updateTranslations({
        fr: { [icuHash(updatedMessage)]: 'Mis à jour {name}' },
      });
      await settle(
        cache.lookupTranslationWithFallback('fr', laterMessage, icu)
      );

      const expected = [
        [message, lookupOptions, translatedString],
        [runtimeMessage, icu, `tx:${icuHash(runtimeMessage)}`],
        [updatedMessage, icu, 'Mis à jour {name}'],
        [laterMessage, icu, `tx:${icuHash(laterMessage)}`],
      ] as const;
      for (const [source, options, translation] of expected) {
        expect(cache.lookupTranslation('fr', source, options)).toBe(
          translation
        );
        expect(savedLookup(source, options)).toBe(translation);
        await expect(
          cache.lookupTranslationWithFallback('fr', source, options)
        ).resolves.toBe(translation);
      }
      expect(translateMany).toHaveBeenCalledTimes(2);
    });

    it('updateTranslations() changes no table a caller passed in or loaded earlier', async () => {
      const otherHash = icuHash('Goodbye {name}!');
      const loaded = { [expectedHash]: translatedString };
      const seeded = { [expectedHash]: 'Hola {name}!' };
      const cache = createCache({
        loadTranslations: vi.fn().mockResolvedValue(loaded),
      });
      const french = await cache.loadTranslations('fr');
      cache.updateTranslations({ es: seeded });
      const spanish = await cache.loadTranslations('es');

      cache.updateTranslations({
        fr: { [otherHash]: 'Au revoir {name} !' },
        es: { [otherHash]: '¡Adiós {name}!' },
      });

      expect(loaded).toEqual({ [expectedHash]: translatedString });
      expect(french).toEqual({ [expectedHash]: translatedString });
      expect(seeded).toEqual({ [expectedHash]: 'Hola {name}!' });
      expect(spanish).toEqual({ [expectedHash]: 'Hola {name}!' });
      await expect(cache.loadTranslations('es')).resolves.toEqual({
        [expectedHash]: 'Hola {name}!',
        [otherHash]: '¡Adiós {name}!',
      });
    });

    it('updateTranslations() seeds a locale whose loader resolved nothing', async () => {
      const cache = createCache({
        loadTranslations: vi.fn().mockResolvedValue(undefined),
      });
      await cache.loadTranslations('fr');
      expect(cache.getLoadedTranslations('fr')).toEqual({});

      cache.updateTranslations({ fr: { [expectedHash]: translatedString } });

      expect(cache.lookupTranslation('fr', message, lookupOptions)).toBe(
        translatedString
      );
    });

    it('getLoadedTranslations() answers with a copy only for a locale the loader loaded', async () => {
      const cache = createCache({ locales: ['en', 'fr', 'es', 'de'] });
      cache.updateTranslations({ es: { [expectedHash]: 'Hola {name}!' } });
      await cache.loadTranslations('fr');

      expect(cache.getLoadedTranslations('en')).toEqual({});
      expect(cache.getLoadedTranslations('de')).toBeUndefined();
      expect(cache.getLoadedTranslations('es')).toBeUndefined();
      const french = cache.getLoadedTranslations('fr');
      expect(french).toEqual({ [expectedHash]: translatedString });
      french![expectedHash] = 'Changed';
      expect(cache.lookupTranslation('fr', message, lookupOptions)).toBe(
        translatedString
      );

      vi.advanceTimersByTime(DEFAULT_TTL + 1);
      expect(cache.getLoadedTranslations('fr')).toBeUndefined();
    });

    it('getLoadedTranslations() tells a locale the loader loaded as empty from one it has not loaded', async () => {
      const cache = createCache({
        loadTranslations: vi.fn().mockResolvedValue({}),
      });
      expect(cache.getLoadedTranslations('fr')).toBeUndefined();

      await cache.loadTranslations('fr');

      expect(cache.getLoadedTranslations('fr')).toEqual({});
    });

    it('updateTranslations() does not fire onTranslationsCacheMiss', async () => {
      const cache = createCache();
      const onTranslationsCacheMiss = vi.fn();
      cache.setTranslationsCacheMissListener(onTranslationsCacheMiss);

      cache.updateTranslations({ es: { [expectedHash]: 'Hola {name}!' } });
      await cache.loadTranslations('fr');
      cache.updateTranslations({ fr: { [expectedHash]: 'Salut {name} !' } });

      expect(onTranslationsCacheMiss).not.toHaveBeenCalled();
    });
  });

  describe('getLookupTranslation()', () => {
    it('returns an identity resolver for the default locale', async () => {
      const loadTranslations = vi.fn().mockResolvedValue({});
      const cache = createCache({ loadTranslations });

      const resolver = await cache.getLookupTranslation('en');

      expect(resolver(message, lookupOptions)).toBe(message);
      // Even unknown messages come back unchanged, with no load attempted
      expect(resolver('Anything at all')).toBe('Anything at all');
      expect(loadTranslations).not.toHaveBeenCalled();
    });

    it('resolves loaded translations and misses unknown hashes', async () => {
      const cache = createCache();

      const resolver = await cache.getLookupTranslation('fr');

      expect(resolver(message, lookupOptions)).toBe(translatedString);
      expect(resolver('Not translated', icu)).toBeUndefined();
    });

    it('honors options.$locale for the default locale and other loaded locales', async () => {
      const loadTranslations = vi.fn(async (locale: string) => ({
        [expectedHash]: locale === 'fr' ? translatedString : 'Hola {name}!',
      }));
      const cache = createCache({ loadTranslations });
      const spanish = { ...lookupOptions, $locale: 'es' };

      const resolver = await cache.getLookupTranslation('fr');

      expect(resolver(message, { ...lookupOptions, $locale: 'en' })).toBe(
        message
      );
      // Another locale only resolves synchronously once it has been loaded
      expect(resolver(message, spanish)).toBeUndefined();
      await cache.loadTranslations('es');
      expect(resolver(message, spanish)).toBe('Hola {name}!');
    });

    it('keeps the loaded snapshot when cacheExpiryTime is 0', async () => {
      const cache = createCache({ cacheExpiryTime: 0 });

      const lookupTranslation = await cache.getLookupTranslation('fr');

      expect(
        cache.lookupTranslation('fr', message, lookupOptions)
      ).toBeUndefined();
      expect(lookupTranslation(message, lookupOptions)).toBe(translatedString);
    });

    describe('prefetchEntries', () => {
      const devCredentials = {
        projectId: 'test-project',
        apiKey: 'gtx-dev-key',
      };
      const prefetched = translated({ [expectedHash]: 'Préchargé {name} !' });

      it('is a no-op when dev hot reload is disabled', async () => {
        const cache = createCache({
          loadTranslations: vi.fn().mockResolvedValue({}),
        });

        const resolver = await cache.getLookupTranslation('fr');
        await resolver.prefetchEntries?.([
          { content: message, options: lookupOptions },
        ]);

        expect(translateMany).not.toHaveBeenCalled();
        expect(resolver(message, lookupOptions)).toBeUndefined();
      });

      it('runtime-translates missing entries when dev hot reload is enabled', async () => {
        vi.stubEnv('NODE_ENV', 'development');
        translateMany.mockResolvedValue(prefetched);
        const cache = createCache({
          ...devCredentials,
          loadTranslations: vi.fn().mockResolvedValue({}),
        });

        const resolver = await cache.getLookupTranslation('fr');
        await settle(
          resolver.prefetchEntries!([
            { content: message, options: lookupOptions },
          ])
        );

        expect(translateMany).toHaveBeenCalledTimes(1);
        const [sources, requestOptions] = translateMany.mock.calls[0];
        expect(Object.keys(sources)).toEqual([expectedHash]);
        expect(requestOptions).toMatchObject({ targetLocale: 'fr' });
        // The prefetched translation is now available synchronously
        expect(resolver(message, lookupOptions)).toBe('Préchargé {name} !');
      });

      it('drops entries for other locales and warns', async () => {
        vi.stubEnv('NODE_ENV', 'development');
        translateMany.mockResolvedValue(prefetched);
        const cache = createCache({
          ...devCredentials,
          loadTranslations: vi.fn().mockResolvedValue({}),
        });

        const resolver = await cache.getLookupTranslation('fr');
        await settle(
          resolver.prefetchEntries!([
            { content: message, options: lookupOptions },
            { content: 'Other message', options: { ...icu, $locale: 'es' } },
          ])
        );

        expect(warnSpy).toHaveBeenCalledWith(
          expect.stringContaining('prefetchEntries must all be the same locale')
        );
        // Only the matching-locale entry is requested
        expect(translateMany).toHaveBeenCalledTimes(1);
        expect(Object.keys(translateMany.mock.calls[0][0])).toEqual([
          expectedHash,
        ]);
      });

      it('does not re-request entries already in the cache', async () => {
        vi.stubEnv('NODE_ENV', 'development');
        const cache = createCache(devCredentials);

        const resolver = await cache.getLookupTranslation('fr');
        await settle(
          resolver.prefetchEntries!([
            { content: message, options: lookupOptions },
          ])
        );

        expect(translateMany).not.toHaveBeenCalled();
        expect(resolver(message, lookupOptions)).toBe(translatedString);
      });
    });
  });

  describe('runtime translation', () => {
    it('passes runtimeTranslation timeout and metadata through to GTRuntime.translateMany', async () => {
      const options: LookupOptions = {
        ...lookupOptions,
        $id: 'greeting.hello',
        $maxChars: 40,
        $requiresReview: true,
      };
      const hash = hashContent(message, options);
      translateMany.mockResolvedValue(translated({ [hash]: translatedString }));
      const cache = new I18nCache({
        loadTranslations: async () => ({}),
        runtimeTranslation: {
          timeout: 5000,
          metadata: { sourceLocale: 'en', modelProvider: 'OPENAI' },
        },
      });

      await expect(
        settle(cache.lookupTranslationWithFallback('fr', message, options))
      ).resolves.toBe(translatedString);

      expect(translateMany).toHaveBeenCalledExactlyOnceWith(
        {
          [hash]: {
            source: message,
            metadata: {
              hash,
              context: 'greeting',
              id: 'greeting.hello',
              maxChars: 40,
              requiresReview: true,
              dataFormat: 'ICU',
            },
          },
        },
        {
          sourceLocale: 'en',
          modelProvider: 'OPENAI',
          targetLocale: 'fr',
        },
        5000
      );
    });

    it('defaults the timeout to 12 seconds', async () => {
      const cache = new I18nCache({ loadTranslations: async () => ({}) });

      await settle(cache.lookupTranslationWithFallback('fr', 'Hello!', icu));

      expect(translateMany).toHaveBeenCalledExactlyOnceWith(
        expect.any(Object),
        { targetLocale: 'fr' },
        12_000
      );
    });

    it.each([
      ['forwards the top-level model provider', {}, 'ANTHROPIC'],
      [
        'prefers runtime translation metadata over the top-level model provider',
        { runtimeTranslation: { metadata: { modelProvider: 'OPENAI' } } },
        'OPENAI',
      ],
    ])('%s', async (_name, params, modelProvider) => {
      const cache = createCache({
        loadTranslations: async () => ({}),
        modelProvider: 'ANTHROPIC',
        ...params,
      });

      await settle(cache.lookupTranslationWithFallback('fr', 'Hello!', icu));

      expect(translateMany.mock.calls[0][1]).toEqual({
        targetLocale: 'fr',
        modelProvider,
      });
    });

    it('emits translations-cache-miss when a runtime translation resolves', async () => {
      const unknownMessage = 'Unknown message';
      const unknownHash = icuHash(unknownMessage);
      translateMany.mockResolvedValue(
        translated({ [unknownHash]: 'Message inconnu' })
      );
      const cache = createCache();
      const onTranslationsCacheMiss = vi.fn();
      cache.setTranslationsCacheMissListener(onTranslationsCacheMiss);

      await expect(
        settle(cache.lookupTranslationWithFallback('fr', unknownMessage, icu))
      ).resolves.toBe('Message inconnu');

      expect(onTranslationsCacheMiss).toHaveBeenCalledExactlyOnceWith({
        locale: 'fr',
        hash: unknownHash,
        translation: 'Message inconnu',
      });
    });

    it('deduplicates concurrent misses for the same message', async () => {
      const unknownMessage = 'Unknown message';
      const unknownHash = icuHash(unknownMessage);
      translateMany.mockResolvedValue(
        translated({ [unknownHash]: 'Message inconnu' })
      );
      const cache = createCache({
        loadTranslations: vi.fn().mockResolvedValue({}),
      });
      const onTranslationsCacheMiss = vi.fn();
      cache.setTranslationsCacheMissListener(onTranslationsCacheMiss);

      await expect(
        settle(
          Promise.all([
            cache.lookupTranslationWithFallback('fr', unknownMessage, icu),
            cache.lookupTranslationWithFallback('fr', unknownMessage, icu),
          ])
        )
      ).resolves.toEqual(['Message inconnu', 'Message inconnu']);

      expect(translateMany).toHaveBeenCalledTimes(1);
      expect(Object.keys(translateMany.mock.calls[0][0])).toEqual([
        unknownHash,
      ]);
      expect(onTranslationsCacheMiss).toHaveBeenCalledOnce();
    });

    it('notifies no miss for a failed request, and one for its retry', async () => {
      const unknownMessage = 'Unknown message';
      vi.stubEnv('NODE_ENV', 'development');
      translateMany
        .mockRejectedValueOnce(new Error('API down'))
        .mockResolvedValue(
          translated({ [icuHash(unknownMessage)]: 'Message inconnu' })
        );
      const cache = createCache({
        loadTranslations: vi.fn().mockResolvedValue({}),
      });
      const onTranslationsCacheMiss = vi.fn();
      cache.setTranslationsCacheMissListener(onTranslationsCacheMiss);
      const lookups = () =>
        settle(
          Promise.all([
            cache.lookupTranslationWithFallback('fr', unknownMessage, icu),
            cache.lookupTranslationWithFallback('fr', unknownMessage, icu),
          ])
        );

      await expect(lookups()).rejects.toThrow('API down');
      expect(onTranslationsCacheMiss).not.toHaveBeenCalled();

      await expect(lookups()).resolves.toEqual([
        'Message inconnu',
        'Message inconnu',
      ]);
      expect(onTranslationsCacheMiss).toHaveBeenCalledOnce();
    });

    it.each([
      ['batches concurrent misses into a single call', ['One', 'Two'], 1],
      [
        'splits misses that exceed maxBatchSize into separate calls',
        ['One', 'Two', 'Three'],
        2,
      ],
    ])('%s', async (_name, sources, calls) => {
      translateMany.mockImplementation(async (requests) =>
        translated(
          Object.fromEntries(Object.keys(requests).map((hash) => [hash, hash]))
        )
      );
      const cache = new I18nCache({
        loadTranslations: async () => ({}),
        batchConfig: { maxBatchSize: 2 },
      });

      const results = await settle(
        Promise.all(
          sources.map((source) =>
            cache.lookupTranslationWithFallback('fr', source, icu)
          )
        )
      );

      // The batching contract: no request exceeds maxBatchSize and each miss
      // is covered exactly once. Which miss lands in which batch is an
      // implementation detail.
      expect(results).toEqual(sources.map(icuHash));
      const batches = translateMany.mock.calls.map(([requests]) =>
        Object.keys(requests)
      );
      expect(batches).toHaveLength(calls);
      for (const batch of batches) {
        expect(batch.length).toBeLessThanOrEqual(2);
      }
      expect(batches.flat().sort()).toEqual(sources.map(icuHash).sort());
    });
  });

  describe('expiry', () => {
    it.each([
      { cacheExpiryTime: undefined, expected: DEFAULT_TTL },
      { cacheExpiryTime: null, expected: null },
      { cacheExpiryTime: 0, expected: 0 },
    ])(
      'getCacheExpiryTime() resolves $cacheExpiryTime to $expected',
      ({ cacheExpiryTime, expected }) => {
        expect(createCache({ cacheExpiryTime }).getCacheExpiryTime()).toBe(
          expected
        );
      }
    );

    it('expires translations after the default TTL and reloads on demand', async () => {
      const loadTranslations = vi
        .fn()
        .mockResolvedValueOnce({ [expectedHash]: translatedString })
        .mockResolvedValueOnce({ [expectedHash]: 'Salut {name} !' });
      const cache = createCache({ loadTranslations });

      await cache.loadTranslations('fr');

      // Just under the default TTL: still cached
      vi.advanceTimersByTime(DEFAULT_TTL - 1);
      expect(cache.lookupTranslation('fr', message, lookupOptions)).toBe(
        translatedString
      );

      // Past the default TTL: sync lookups miss
      vi.advanceTimersByTime(2);
      expect(
        cache.lookupTranslation('fr', message, lookupOptions)
      ).toBeUndefined();

      // Loading again invokes the loader a second time and repopulates
      const reloaded = await cache.loadTranslations('fr');
      expect(reloaded[expectedHash]).toBe('Salut {name} !');
      expect(loadTranslations).toHaveBeenCalledTimes(2);
      expect(cache.lookupTranslation('fr', message, lookupOptions)).toBe(
        'Salut {name} !'
      );
    });

    it('keeps the values of a reloaded locale only when the loader returns the same table', async () => {
      const table = { [expectedHash]: ['Bonjour'] };
      const loadTranslations = vi
        .fn()
        .mockResolvedValueOnce(table)
        .mockResolvedValueOnce(table)
        .mockResolvedValueOnce({ ...table });
      const cache = createCache({ cacheExpiryTime: 0, loadTranslations });
      const lookup = async () =>
        (await cache.getLookupTranslation('fr'))(message, lookupOptions);

      const loaded = await lookup();
      const sameTable = await lookup();
      const newTable = await lookup();

      expect(loadTranslations).toHaveBeenCalledTimes(3);
      expect(loaded).toEqual(['Bonjour']);
      expect(loaded).not.toBe(table[expectedHash]);
      expect(sameTable).toBe(loaded);
      expect(newTable).toEqual(['Bonjour']);
      expect(newTable).not.toBe(loaded);
    });

    it('sends no runtime translation of an earlier load after a reload of the same table', async () => {
      const runtimeMessage = 'Runtime {name}';
      const table = { [expectedHash]: translatedString };
      translateMany.mockResolvedValue(
        translated({ [icuHash(runtimeMessage)]: 'Exécution {name}' })
      );
      const cache = createCache({
        cacheExpiryTime: 0,
        loadTranslations: vi.fn().mockResolvedValue(table),
      });

      await settle(
        cache.lookupTranslationWithFallback('fr', runtimeMessage, icu)
      );

      expect(await cache.loadTranslations('fr')).toEqual(table);
      expect(table).toEqual({ [expectedHash]: translatedString });
    });

    it("restores the loader's translations after a snapshot replaced them, when the reload returns the same table", async () => {
      const table = { [expectedHash]: translatedString };
      const cache = createCache({
        cacheExpiryTime: 60_000,
        loadTranslations: vi.fn().mockResolvedValue(table),
      });
      await cache.loadTranslations('fr');

      cache.updateTranslations({ fr: { [expectedHash]: 'Salut {name} !' } });
      vi.advanceTimersByTime(60_001);

      expect(await cache.loadTranslations('fr')).toEqual(table);
    });

    it('keeps the latest snapshot value of a key the loader omits, when the reload returns the same table', async () => {
      const cache = createCache({
        cacheExpiryTime: 60_000,
        loadTranslations: vi
          .fn()
          .mockResolvedValue({ [expectedHash]: translatedString }),
      });
      await cache.loadTranslations('fr');
      cache.updateTranslations({ fr: { snapshotOnly: 'old' } });
      vi.advanceTimersByTime(60_001);

      cache.updateTranslations({ fr: { snapshotOnly: 'new' } });
      await cache.ensureTranslations('fr');

      expect((await cache.loadTranslations('fr')).snapshotOnly).toBe('new');
    });

    it('returns a strict snapshot in one load even when the cache expires immediately', async () => {
      const table = { [expectedHash]: translatedString };
      const loadTranslations = vi
        .fn()
        .mockResolvedValueOnce(table)
        .mockRejectedValue(new Error('offline'));
      const cache = createCache({ cacheExpiryTime: 0, loadTranslations });

      await expect(cache.loadTranslationsOrThrow('fr')).resolves.toEqual(table);
      await expect(cache.loadTranslationsOrThrow('fr')).rejects.toThrow(
        'offline'
      );
      expect(loadTranslations).toHaveBeenCalledTimes(2);
    });

    it('finds nothing while a reload fails, then loads the same table again', async () => {
      const table = { [expectedHash]: translatedString };
      const loadTranslations = vi
        .fn()
        .mockResolvedValueOnce(table)
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue(table);
      const cache = createCache({ cacheExpiryTime: 0, loadTranslations });

      await cache.getLookupTranslation('fr');
      const failed = await cache.getLookupTranslation('fr');
      const retried = await cache.getLookupTranslation('fr');

      expect(failed(message, lookupOptions)).toBeUndefined();
      expect(loadTranslations).toHaveBeenCalledTimes(3);
      expect(retried(message, lookupOptions)).toBe(translatedString);
    });

    it('cacheExpiryTime: null never expires translations', async () => {
      const loadTranslations = vi
        .fn()
        .mockResolvedValue({ [expectedHash]: translatedString });
      const cache = createCache({ cacheExpiryTime: null, loadTranslations });

      await cache.loadTranslations('fr');

      vi.advanceTimersByTime(999_999_999);

      expect(cache.lookupTranslation('fr', message, lookupOptions)).toBe(
        translatedString
      );

      // Re-loading does not hit the loader again
      await cache.loadTranslations('fr');
      expect(loadTranslations).toHaveBeenCalledTimes(1);
    });

    it('starts the TTL when the load resolves, not when it starts', async () => {
      let resolveTranslations!: (translations: Record<string, string>) => void;
      const loadTranslations = vi.fn().mockReturnValue(
        new Promise((resolve) => {
          resolveTranslations = resolve;
        })
      );
      const cache = createCache({ cacheExpiryTime: 5000, loadTranslations });

      const loadPromise = cache.loadTranslations('fr');
      vi.advanceTimersByTime(4000);
      resolveTranslations({ [expectedHash]: translatedString });
      await loadPromise;

      // 4999ms after the load resolved: still cached
      vi.advanceTimersByTime(4999);
      expect(cache.lookupTranslation('fr', message, lookupOptions)).toBe(
        translatedString
      );

      // Past the TTL measured from resolution: expired
      vi.advanceTimersByTime(2);
      expect(
        cache.lookupTranslation('fr', message, lookupOptions)
      ).toBeUndefined();
    });

    it('loads lazily and deduplicates concurrent loads for the same locale', async () => {
      const loadTranslations = vi
        .fn()
        .mockResolvedValue({ [expectedHash]: translatedString });
      const cache = createCache({ loadTranslations });
      expect(loadTranslations).not.toHaveBeenCalled();

      const [translationsA, translationsB] = await Promise.all([
        cache.loadTranslations('fr'),
        cache.loadTranslations('fr'),
      ]);

      expect(loadTranslations).toHaveBeenCalledExactlyOnceWith('fr');
      expect(translationsA).toEqual(translationsB);
    });
  });

  // Errors throw in development and are logged-and-swallowed in production.
  // getRuntimeEnvironment() treats every NODE_ENV except 'development' as
  // production, so vitest's default 'test' env exercises the production path.
  describe('error handling', () => {
    it('development: an unknown locale reads as a miss without logging or throwing', () => {
      vi.stubEnv('NODE_ENV', 'development');
      const cache = createCache();

      expect(
        cache.lookupTranslation(invalidLocale, message, lookupOptions)
      ).toBeUndefined();
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it('production: a failing translations loader is logged and swallowed', async () => {
      const cache = createCache({
        loadTranslations: vi.fn().mockRejectedValue(new Error('Load failed')),
      });

      await expect(cache.loadTranslations('fr')).resolves.toEqual({});
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Load failed')
      );

      // The fallback path also swallows the loader failure
      errorSpy.mockClear();
      await expect(
        cache.lookupTranslationWithFallback('fr', message, lookupOptions)
      ).resolves.toBeUndefined();
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Load failed')
      );
    });

    it('production: a locale that failed to load misses its own lookups and still honors options.$locale', async () => {
      const cache = createCache({
        loadTranslations: vi.fn(async (locale: string) => {
          if (locale === 'fr') throw new Error('Load failed');
          return { [expectedHash]: 'Hola {name}!' };
        }),
      });
      await cache.loadTranslations('es');

      const resolver = await cache.getLookupTranslation('fr');

      // The source is not its own translation
      expect(resolver(message, lookupOptions)).toBeUndefined();
      // As with a catalog that loaded empty
      expect(resolver(message, { ...lookupOptions, $locale: 'en' })).toBe(
        message
      );
      expect(resolver(message, { ...lookupOptions, $locale: 'es' })).toBe(
        'Hola {name}!'
      );
    });

    it('development: a failing translations loader rejects', async () => {
      vi.stubEnv('NODE_ENV', 'development');
      const cache = createCache({
        loadTranslations: vi.fn().mockRejectedValue(new Error('Load failed')),
      });

      await expect(cache.loadTranslations('fr')).rejects.toThrow('Load failed');
      await expect(
        cache.lookupTranslationWithFallback('fr', message, lookupOptions)
      ).rejects.toThrow('Load failed');
    });

    it.each(['production', 'development'])(
      '%s: a runtime translateMany rejection is swallowed in production and rejects in development',
      async (environment) => {
        vi.stubEnv('NODE_ENV', environment);
        translateMany.mockRejectedValue(new Error('API down'));
        const cache = createCache({
          loadTranslations: vi.fn().mockResolvedValue({}),
        });

        const lookup = settle(
          cache.lookupTranslationWithFallback('fr', message, lookupOptions)
        );
        if (environment === 'development') {
          await expect(lookup).rejects.toThrow('API down');
        } else {
          await expect(lookup).resolves.toBeUndefined();
          expect(errorSpy).toHaveBeenCalledWith(
            expect.stringContaining('API down')
          );
        }
      }
    );

    it.each([
      [
        'a projectId',
        { projectId: undefined },
        "gt-i18n Error: Runtime translation needs a projectId. Set `projectId` in your framework's GT configuration, or disable runtime translation.",
      ],
      [
        'an API key',
        { apiKey: undefined },
        "gt-i18n Error: Runtime translation needs an API key. Set `apiKey` in your framework's GT configuration or the GT_API_KEY environment variable, or disable runtime translation.",
      ],
    ])(
      'development: runtime translation without %s rejects each request with framework guidance',
      async (_name, missing, error) => {
        vi.stubEnv('NODE_ENV', 'development');
        // The entry point resolves the key; a key in the environment is not read here.
        vi.stubEnv('GT_API_KEY', 'env-key');
        const fetchSpy = mockFetchResponse({});
        initConfig(missing);
        const cache = new I18nCache({
          loadTranslations: async () => ({}),
          runtimeTranslation: {},
        });

        await expect(
          settle(
            cache.lookupTranslationWithFallback('fr', message, lookupOptions)
          )
        ).rejects.toThrow(error);
        expect(fetchSpy).not.toHaveBeenCalled();
      }
    );

    it('production: a runtime translateMany success:false entry resolves undefined', async () => {
      translateMany.mockResolvedValue({
        [expectedHash]: { success: false, error: new Error('nope') },
      } as never);
      const cache = createCache({
        loadTranslations: vi.fn().mockResolvedValue({}),
      });

      await expect(
        settle(
          cache.lookupTranslationWithFallback('fr', message, lookupOptions)
        )
      ).resolves.toBeUndefined();
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('nope'));
    });
  });
});
