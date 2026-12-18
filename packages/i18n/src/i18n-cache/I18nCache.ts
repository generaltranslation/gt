import { createGTRuntime } from '../i18n-config/createGTRuntime';
import { logger } from '../logs/logger';
import { I18nCacheConfig, I18nCacheConstructorParams } from './types';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { defaultRuntimeApiUrl } from 'generaltranslation/internal';
import type { Content } from '@generaltranslation/format';
import { LookupOptions } from '../translation-functions/types/options';
import { SafeTranslationsLoader } from './translations-manager/translations-loaders/types';
import {
  createTranslateManyFactory,
  type CreateTranslateMany,
} from './translations-manager/utils/createTranslateMany';
import { routeCreateTranslationLoader } from './translations-manager/translations-loaders/routeCreateTranslationLoader';
import { getLoadTranslationsType } from './utils/getLoadTranslationsType';
import { ResourceCache } from './translations-manager/ResourceCache';
import { DEFAULT_CACHE_EXPIRY_TIME } from './translations-manager/utils/constants';
import { TranslationsCache } from './translations-manager/TranslationsCache';
import type {
  Hash,
  LocaleKey,
  TranslationKey,
} from './translations-manager/TranslationsCache';
import { guard, guardAsync, handleCacheError } from './utils/handleCacheError';
import { getI18nConfig } from '../i18n-config/singleton-operations';
import { isDevHotReloadEnabled } from '../i18n-config/isDevHotReloadEnabled';
import { getI18nCache, isI18nCacheInitialized } from './singleton-operations';
import { tellOfLoadedLocale } from '../setup/localeChanges';
import { getRuntimeEnvironment } from '../utils/getRuntimeEnvironment';
import { copyJson } from '../utils/copyJson';

/**
 * Default translation timeout in milliseconds for a runtime translation request
 */
const DEFAULT_TRANSLATION_TIMEOUT = 12_000; // 12 seconds

/**
 * A translation resolver is a function that synchronously resolves a translation
 * @template U - The type of the translation (default: Content)
 * @param {U} content - The content to get the translation for
 * @param {LookupOptions} [options] - The options for the translation
 * @returns {U | undefined} The translation for the given content and options or undefined if the translation is not found
 */
type TranslationResolver<U extends Content = Content> = <T extends U = U>(
  content: T,
  options?: LookupOptions
) => T | undefined;

/**
 * Callback function to prefetch entries during the async period
 */
type PrefetchEntriesType<TranslationType extends Content> = (
  prefetchEntries: TranslationKey<TranslationType>[]
) => Promise<void>;

/**
 * Event fired when a runtime translation resolves a cache miss
 */
export type TranslationsCacheMissEvent<
  TranslationValue extends Content = Content,
> = {
  locale: LocaleKey;
  hash: Hash;
  translation: TranslationValue;
};

/**
 * Class for managing translation functionality
 * @template TranslationValue - The type of the translation that will be cached
 */
class I18nCache<TranslationValue extends Content = Content> {
  protected config: I18nCacheConfig;

  /**
   * Single dev hot-reload listener for runtime-translation cache misses.
   * Subclasses that add cache-miss behavior should wrap any existing listener
   * instead of overwriting it.
   */
  protected onTranslationsCacheMiss?: (
    event: TranslationsCacheMissEvent<TranslationValue>
  ) => void;

  /**
   * Locale-keyed cache for translations
   */
  private translations: ResourceCache<
    LocaleKey,
    TranslationsCache<TranslationValue>
  >;

  /**
   * The table a custom loader last returned for each locale, and the copy of
   * it that caches built from it share: a loader that returns the same table
   * again is not copied again.
   */
  private lastLoaded = new Map<
    LocaleKey,
    {
      table: Readonly<Record<Hash, TranslationValue>>;
      base: Readonly<Record<Hash, TranslationValue>>;
    }
  >();

  private remembersLoadedTables: boolean;

  /**
   * Creates a locale-bound translateMany for runtime translation
   */
  private createTranslateMany: CreateTranslateMany;

  /** Read once at construction; decides whether cache errors throw or log. */
  private environment = getRuntimeEnvironment();

  /**
   * Creates an instance of I18nCache.
   * TODO: resolve gtConfig from just file path
   * @param params - The parameters for the I18nCache constructor
   * @param params.config - The configuration for the I18nCache
   */
  constructor(params: I18nCacheConstructorParams) {
    // Validation
    validateCacheParams(params);

    this.config = {
      modelProvider: params.modelProvider,
      cacheExpiryTime:
        params.cacheExpiryTime === undefined
          ? DEFAULT_CACHE_EXPIRY_TIME
          : params.cacheExpiryTime,
      batchConfig: params.batchConfig,
      runtimeTranslation: params.runtimeTranslation,
    };

    // Create cache miss handlers
    const loadTranslationsType = getLoadTranslationsType(params);
    // The remote loaders parse a new table on every load, and a locale that never expires is not loaded again.
    this.remembersLoadedTables =
      loadTranslationsType === 'custom' && this.config.cacheExpiryTime !== null;
    const loadTranslations = routeCreateTranslationLoader({
      loadTranslations: params.loadTranslations,
      type: loadTranslationsType,
      remoteTranslationLoaderParams: {
        cacheUrl: params.cacheUrl,
        projectId: params.projectId,
        _versionId: params._versionId,
        _branchId: params._branchId,
      },
    }) as SafeTranslationsLoader<TranslationValue>;
    // Without a project ID or API key, each runtime translation request rejects.
    const i18nConfig = getI18nConfig();
    this.createTranslateMany = createTranslateManyFactory(
      () => createGTRuntime(i18nConfig),
      this.config.runtimeTranslation?.timeout ?? DEFAULT_TRANSLATION_TIMEOUT,
      {
        ...(this.config.modelProvider && {
          modelProvider: this.config.modelProvider,
        }),
        ...this.config.runtimeTranslation?.metadata,
      }
    );

    // Setup locale-keyed caches
    this.translations = new ResourceCache<
      LocaleKey,
      TranslationsCache<TranslationValue>
    >({
      ttl: this.config.cacheExpiryTime,
      load: async (locale) =>
        this.createTranslationsCache(
          locale,
          this.copyLoadedTable(locale, await loadTranslations(locale))
        ),
      // What a snapshot supplied and the loader did not is kept.
      onReplace: (replaced, loaded) => replaced.mergeLoaded(loaded),
      // A store that rendered the source in this locale until now has listeners to tell.
      onLoad: (locale) => {
        // A load from a cache replaced by a later setup must not notify the new store.
        if (isI18nCacheInitialized() && Object.is(getI18nCache(), this)) {
          tellOfLoadedLocale(locale);
        }
      },
    });
  }

  // ========== Cache Factories ========== //

  private copyLoadedTable(
    locale: LocaleKey,
    loaded: Readonly<Record<Hash, TranslationValue>> | null | undefined
  ): Readonly<Record<Hash, TranslationValue>> {
    const last = this.lastLoaded.get(locale);
    if (loaded && last?.table === loaded) return last.base;
    const base = copyJson(loaded ?? {});
    if (this.remembersLoadedTables && loaded && typeof loaded === 'object') {
      this.lastLoaded.set(locale, { table: loaded, base });
    } else {
      this.lastLoaded.delete(locale);
    }
    return base;
  }

  private createTranslationsCache(
    locale: LocaleKey,
    base: Readonly<Record<Hash, TranslationValue>>
  ): TranslationsCache<TranslationValue> {
    return new TranslationsCache<TranslationValue>({
      base,
      translateMany: this.createTranslateMany(locale),
      batchConfig: this.config.batchConfig,
      onMiss: (hash, translation) =>
        this.onTranslationsCacheMiss?.({ locale, hash, translation }),
    });
  }

  // ========== Getters and Setters ========== //

  /** The translation TTL in milliseconds: `null` never expires. */
  getCacheExpiryTime(): number | null {
    return this.config.cacheExpiryTime;
  }

  /**
   * Stays the same object while the locale's translations stay cached, and
   * changes when they are loaded again or replaced: `undefined` while none are.
   */
  getCachedTranslationsVersion(locale: string): object | undefined {
    return this.translations.get(locale);
  }

  // ========== Translation Updates ========== //

  /** Replace a full locale snapshot and return a way to restore the displaced catalog. */
  replaceTranslations(
    locale: LocaleKey,
    translations: Record<Hash, TranslationValue>
  ): () => void {
    const existing = this.translations.get(locale);
    const base = copyJson(translations);
    const cache = existing ?? this.createTranslationsCache(locale, base);
    const previous = existing?.replaceBase(base);
    const loaded = this.translations.peekLoaded(locale) !== undefined;
    if (!existing) this.translations.set(locale, cache);
    return () => {
      if (this.translations.get(locale) !== cache) return;
      cache.replaceBase(previous ?? {});
      if (!existing && !cache.hasAdditions()) this.translations.delete(locale);
      else if (!loaded) this.translations.set(locale, cache);
    };
  }

  updateTranslations(
    translationsSnapshot: Record<LocaleKey, Record<Hash, TranslationValue>>
  ): void {
    for (const locale in translationsSnapshot) {
      // `locale` is one of the snapshot's own keys.
      const translations = translationsSnapshot[locale]!;
      const txCache = this.translations.get(locale);
      if (txCache) {
        txCache.update(translations);
      } else {
        this.translations.set(
          locale,
          this.createTranslationsCache(locale, copyJson(translations))
        );
      }
    }
  }

  // ========== Translation Resolution ========== //

  /**
   * Loads in translations for a given locale
   * Edge case usage: access the translations object directly
   */
  async loadTranslations(
    locale: string
  ): Promise<Record<Hash, TranslationValue>> {
    return guardAsync(this.handleError, {}, async () => {
      if (locale === getI18nConfig().getDefaultLocale()) {
        return {};
      }

      const txCache = await this.translations.getOrLoad(locale);

      // Get the translations
      return txCache.getInternalCache();
    });
  }

  /**
   * Loads a locale's translations into the cache, and rejects when the load
   * fails, whatever the environment: for a caller that must not change to a
   * locale it could not load. A failed load is not kept, so a later call
   * loads again. A locale that updateTranslations() put in the cache is
   * loaded too, since a provider's snapshot can hold part of a locale; the
   * loader's translations then replace the snapshot's, and the rest is kept.
   */
  async ensureTranslations(locale: string): Promise<void> {
    if (locale === getI18nConfig().getDefaultLocale()) return;
    await this.translations.getLoaded(locale);
  }

  /** Like ensureTranslations(), but returns the same load's snapshot even when the TTL is zero. */
  async loadTranslationsOrThrow(
    locale: string
  ): Promise<Record<Hash, TranslationValue>> {
    if (locale === getI18nConfig().getDefaultLocale()) return {};
    return (await this.translations.getLoaded(locale)).getInternalCache();
  }

  /**
   * A copy of a locale's translations, without loading: `{}` for the default
   * locale, and `undefined` unless the loader has loaded the locale and it has
   * not expired, since updateTranslations() can hold part of a locale.
   */
  getLoadedTranslations(
    locale: string
  ): Record<Hash, TranslationValue> | undefined {
    if (locale === getI18nConfig().getDefaultLocale()) return {};
    return this.translations.peekLoaded(locale)?.getInternalCache();
  }

  /**
   * Just lookup a translation
   */
  lookupTranslation<T extends TranslationValue = TranslationValue>(
    locale: string,
    content: T,
    options: LookupOptions
  ): T | undefined {
    return guard<T | undefined>(this.handleError, undefined, () => {
      if (locale === getI18nConfig().getDefaultLocale()) return content;
      return this.translations.get(locale)?.get({ content, options });
    });
  }

  /**
   * Look up a translation
   * If it's not found, use the fallback (runtime translate)
   */
  async lookupTranslationWithFallback<
    T extends TranslationValue = TranslationValue,
  >(
    locale: string,
    content: T,
    options: LookupOptions
  ): Promise<T | undefined> {
    return guardAsync<T | undefined>(this.handleError, undefined, () =>
      this.lookupTranslationWithFallbackResolved(locale, content, options)
    );
  }

  /**
   * Saves a current lookup translation function immune to expiry
   * Useful for operations involving lookup callbacks like useGT()
   * @param locale - The locale to get the lookup translation for
   * @returns A lookup translation function
   *
   * @important prefetchEntries must all be the same locale
   */
  async getLookupTranslation(locale: string): Promise<
    TranslationResolver<TranslationValue> & {
      prefetchEntries?: PrefetchEntriesType<TranslationValue>;
    }
  > {
    return guardAsync<TranslationResolver<TranslationValue>>(
      this.handleError,
      () => undefined,
      async () => {
        const defaultLocale = getI18nConfig().getDefaultLocale();

        // Early return if i18n is disabled or default locale
        if (locale === defaultLocale) {
          return (content) => content;
        }

        // A locale that failed to load has no translations: its lookups are
        // misses, so the source renders as source and not as its own
        // translation. Lookups in another `$locale` still resolve.
        const asyncBoundaryTxCache = await guardAsync(
          this.handleError,
          undefined,
          () => this.translations.getOrLoad(locale)
        );

        // Prefetch any entries during async block (dev hot reload only)
        const prefetchEntries = async (
          prefetchEntries: TranslationKey<TranslationValue>[] = []
        ) => {
          if (
            process.env.NODE_ENV !== 'production' &&
            isDevHotReloadEnabled()
          ) {
            // Invariant: all prefetchEntries must be the same locale
            // TODO: investigate why we have made this an invariant, we may be able to drop this requirement
            const resolvedPrefetchEntries = prefetchEntries.filter(
              ({ options }) =>
                options.$locale == null || options.$locale === locale
            );
            if (resolvedPrefetchEntries.length !== prefetchEntries.length) {
              logger.warn(
                `I18nCache: getLookupTranslation(): prefetchEntries must all be the same locale, ignoring all entries that are not for ${locale}`
              );
            }

            if (!asyncBoundaryTxCache) return;
            await Promise.allSettled(
              resolvedPrefetchEntries
                .filter((entry) => asyncBoundaryTxCache.get(entry) == null)
                .map((entry) => asyncBoundaryTxCache.miss(entry))
            );
          }
        };

        // Create translation resolver
        const lookupTranslation: TranslationResolver<TranslationValue> = (
          content,
          lookupOptions: LookupOptions = {} as LookupOptions
        ) =>
          guard(this.handleError, undefined, () => {
            const translationLocale = lookupOptions.$locale ?? locale;

            // Default locale, return the content
            if (translationLocale === defaultLocale) return content;

            // Request locale overriden, to attempt a synchronous lookup if an alternate locale is requested
            const txCache =
              translationLocale === locale
                ? asyncBoundaryTxCache
                : this.translations.get(translationLocale);

            // Get the translation
            return txCache?.get({ content, options: lookupOptions });
          });

        Object.assign(lookupTranslation, { prefetchEntries });
        return lookupTranslation;
      }
    );
  }

  // ========== Error Handling ========== //

  /**
   * Handle errors
   * Soft error in production, throw in development
   */
  private handleError = (error: unknown) => {
    handleCacheError('I18nCache', error, this.environment);
  };

  private async lookupTranslationWithFallbackResolved<
    T extends TranslationValue = TranslationValue,
  >(locale: string, content: T, options: LookupOptions): Promise<T> {
    if (locale === getI18nConfig().getDefaultLocale()) {
      return content;
    }

    const txCache = await this.translations.getOrLoad(locale);

    let translation = txCache.get({ content, options });
    if (translation == null) {
      translation = await txCache.miss({ content, options });
    }
    return translation;
  }
}

export { I18nCache };

// ===== Helper Functions ===== //

/**
 * Validate constructor params: log warnings for suspicious configs and throw
 * on hard misconfigurations.
 */

function validateCacheParams(params: I18nCacheConstructorParams): void {
  // Runtime translation against a custom API URL still needs GT credentials
  if (params.runtimeUrl && params.runtimeUrl !== defaultRuntimeApiUrl) {
    if (!params.projectId) {
      logger.warn(
        'I18nCache: ' +
          createDiagnosticMessage({
            whatHappened: 'Runtime translation needs a projectId',
            fix: 'Add projectId to the I18nCache config or disable runtime translation',
          })
      );
    }
    if (!params.apiKey) {
      logger.warn(
        'I18nCache: ' +
          createDiagnosticMessage({
            whatHappened: 'Runtime translation needs an apiKey',
            fix: 'Add credentials to the I18nCache config or disable runtime translation',
          })
      );
    }
  }
}
