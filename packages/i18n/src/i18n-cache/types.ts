import type { RuntimeTranslateManyOptions } from 'generaltranslation/internal';
import type { GTConfig } from 'generaltranslation';
import type { TranslationsLoader } from './translations-manager/translations-loaders/types';
import type { TranslationBatchConfig } from './translations-manager/TranslationsCache';
import type { ConfiguredLocale } from '../i18n-config/I18nConfig';

type RuntimeTranslationConfig = {
  timeout?: number;
  metadata?: RuntimeTranslateManyOptions;
};

/**
 * Parameters for the I18nCache constructor
 */
export type I18nCacheConstructorParams =
  // Pick, not Omit: GTConfig also lists framework keys I18nCache ignores.
  Pick<
    GTConfig,
    | 'localeMatcher'
    | 'localeRouting'
    | 'projectId'
    | 'apiKey'
    | '_versionId'
    | '_branchId'
    | 'cacheUrl'
    | 'runtimeUrl'
    | 'modelProvider'
    | '_disableDevHotReload'
    | '_tagIds'
    | 'files'
  > & {
    /**
     * Locale cache TTL in milliseconds. Undefined uses the default TTL, null
     * disables expiry, and a number sets an explicit TTL. The browser and
     * React Native entry points of gt-react, gt-react-native, gt-next and
     * gt-tanstack-start ignore it: their translations never expire.
     */
    cacheExpiryTime?: number | null;
    loadTranslations?: TranslationsLoader;
    batchConfig?: TranslationBatchConfig;
    runtimeTranslation?: RuntimeTranslationConfig;
  };

/**
 * I18nCache class configuration
 */
export type I18nCacheConfig = {
  modelProvider?: GTConfig['modelProvider'];
  /** Locale cache TTL in milliseconds; null disables expiry. */
  cacheExpiryTime: number | null;
  batchConfig?: TranslationBatchConfig;
  runtimeTranslation?: RuntimeTranslationConfig;
};

/**
 * What keeps the locale: one store per program in a browser or a native app,
 * and one per request on a server, where `setLocale()` does nothing.
 */
export interface ConditionStoreInterface {
  getLocale(): string;
  setLocale(locale: ConfiguredLocale): void;
  /** True when a change is made outside this program's memory, by a page reload or by a server that renders again: `setLocale()` then loads nothing and tells nobody. */
  changesExternally?: boolean;
  /** Load before switching locale when the host uses snapshots instead of the cache. */
  ensureTranslations?(locale: ConfiguredLocale): Promise<void>;
}

/**
 * Condition store contract for runtimes with scoped locale context.
 */
export interface ScopedConditionStoreInterface extends ConditionStoreInterface {
  run<T>(locale: string, callback: () => T): T;
}

/**
 * Async condition store contract for runtimes with scoped locale context.
 */
export interface AsyncReadonlyConditionStoreInterface {
  getLocale(): Promise<string>;
}
