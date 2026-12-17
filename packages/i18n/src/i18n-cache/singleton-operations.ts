import { createDiagnosticMessage } from 'generaltranslation/internal';
import { createGlobalSingleton } from '../globals/createGlobalSingleton';
import { I18nCache } from './I18nCache';
import { Translation } from './translations-manager/utils/types/translation-data';

const i18nCacheSingleton = createGlobalSingleton<I18nCache>({
  namespace: 'i18n',
  key: 'i18nCache',
  source: 'gt-i18n',
  notInitialized: () =>
    createDiagnosticMessage({
      source: 'gt-i18n',
      severity: 'Error',
      whatHappened: 'Cannot read I18nCache before it has been initialized',
      why: 'the internal I18nCache singleton is unavailable',
      fix: 'Initialize GT before accessing I18nCache (call initializeGT() from your GT framework package).',
    }),
});

/**
 * Get the singleton instance of I18nCache
 * @returns The singleton instance of I18nCache
 * @template U - The type of the translation that will be cached
 *
 * Note: should not be consumed by gt-react, consumers should use a wrapper
 */
export function getI18nCache<U extends Translation = Translation>():
  | I18nCache<U>
  | I18nCache<Translation> {
  return i18nCacheSingleton.get();
}

/**
 * Returns the cache of the running code: one a scope supplies, such as gt-node's
 * withGT(), or else the global one. Shared translation functions read this one.
 */
export function getActiveI18nCache<U extends Translation = Translation>():
  | I18nCache<U>
  | I18nCache<Translation> {
  return i18nCacheSingleton.getScoped();
}

/**
 * Configure the singleton instance of I18nCache
 * @param config - The configuration for the I18nCache
 *
 * Wrapper libraries will export a configure function that will call this function.
 *
 * Note: should not be consumed by gt-react, consumers should use a wrapper
 */
export function setI18nCache<TranslationValue extends Translation>(
  i18nCacheInstance: I18nCache<TranslationValue>
): void {
  i18nCacheSingleton.set(i18nCacheInstance as unknown as I18nCache);
}

/**
 * Fills the I18nCache slot until a framework package sets its own cache.
 */
export function setDefaultI18nCache<TranslationValue extends Translation>(
  i18nCacheInstance: I18nCache<TranslationValue>
): void {
  i18nCacheSingleton.setDefault(i18nCacheInstance as unknown as I18nCache);
}
