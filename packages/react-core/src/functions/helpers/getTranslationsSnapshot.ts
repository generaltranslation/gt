import { copyJson, type LocaleKey } from 'gt-i18n/internal';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import { getReactI18nCache } from '../../i18n-cache/singleton-operations';
import {
  getGlobalTranslationsSnapshot,
  isTranslationsSnapshotLoaderInitialized,
  type TranslationsSnapshot,
} from '../../translations-snapshot/singleton-operations';
import { loadGlobalTranslationsSnapshot } from '../../translations-snapshot/loadGlobalTranslationsSnapshot';

/**
 * Serializable cached translations for provider hydration; a failed load
 * yields a snapshot with no entry for the locale, so hydration caches nothing
 * and a later lookup retries. TODO: perhaps move to /i18n for type generics
 *
 * @param locale - The BCP 47 locale code whose translations should be loaded.
 */
export async function getTranslationsSnapshot(
  locale: LocaleKey
): Promise<TranslationsSnapshot> {
  // Production browser clients create no cache.
  if (
    process.env.NODE_ENV === 'production' &&
    isTranslationsSnapshotLoaderInitialized()
  ) {
    await loadGlobalTranslationsSnapshot(locale);
    const loaded = getGlobalTranslationsSnapshot()[locale];
    return loaded ? { [locale]: copyJson(loaded) } : {};
  }
  const i18nCache = getReactI18nCache();
  try {
    // A load that fails must reject so a production cache cannot hand back an
    // empty catalog as if the locale had loaded; hydration would then never retry.
    return { [locale]: await i18nCache.loadTranslationsOrThrow(locale) };
  } catch (error) {
    console.warn(createLoadWarning(locale, error));
    return {};
  }
}

/**
 * Loads a locale's translations into the cache and copies nothing out, for a
 * caller that only waits for them. A failed load warns like
 * getTranslationsSnapshot, and a later lookup retries.
 */
export async function preloadTranslations(locale: LocaleKey): Promise<void> {
  try {
    await getReactI18nCache().getLookupTranslation(locale);
  } catch (error) {
    console.warn(createLoadWarning(locale, error));
  }
}

function createLoadWarning(locale: LocaleKey, error: unknown): string {
  return createDiagnosticMessage({
    source: '@generaltranslation/react-core',
    severity: 'Warning',
    whatHappened: `Could not load translations for locale "${locale}", so content for this locale renders untranslated`,
    why: 'the translation loader failed, usually because translations for this locale have not been generated yet',
    fix: 'Generate translations for this locale, or check your loadTranslations configuration.',
    details: formatDiagnosticErrorDetails(error),
  });
}
