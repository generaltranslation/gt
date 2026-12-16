import type { Content } from '@generaltranslation/format';
import { getI18nCache } from 'gt-i18n/internal';

type Translations = Record<string, Content>;
type Cache = ReturnType<typeof getI18nCache>;

/** Where a translations object is cached, and how to check it still is. */
type CachedEntry = {
  cache: Cache;
  locale: string;
  /** How many times translations were added to the locale when these were cached. */
  version: number;
  /** The cache's translations for the locale when these were cached. */
  cached: object;
};

const cachedTranslations = new WeakMap<Translations, CachedEntry>();

/** Per locale, how many times translations were added to the cache. */
const versions = new Map<string, number>();

/** Records that `translations` were just loaded from the cache. */
export function rememberCachedTranslations(
  locale: string,
  translations: Translations
): void {
  // Strings are cheap to add back, and the request may have changed them.
  if (!hasObject(translations)) return;
  const cache = getI18nCache();
  const cached = cache.getCachedTranslationsVersion(locale);
  if (cached === undefined) return;
  cachedTranslations.set(translations, {
    cache,
    locale,
    version: versions.get(locale) ?? 0,
    cached,
  });
}

/** Records that `translations` were just added to the cache. */
export function rememberAddedTranslations(
  locale: string,
  translations: Translations
): void {
  versions.set(locale, (versions.get(locale) ?? 0) + 1);
  rememberCachedTranslations(locale, translations);
}

/**
 * Whether the cache still holds `translations` for `locale`: nothing was
 * added to the locale since, and the locale's translations did not expire.
 */
export function hasCachedTranslations(
  locale: string,
  translations: Translations
): boolean {
  const entry = cachedTranslations.get(translations);
  if (!entry) return false;
  const cache = getI18nCache();
  return (
    entry.cache === cache &&
    entry.locale === locale &&
    entry.version === (versions.get(locale) ?? 0) &&
    cache.getCachedTranslationsVersion(locale) === entry.cached
  );
}

function hasObject(translations: Translations): boolean {
  for (const key in translations) {
    const value = translations[key];
    if (typeof value === 'object' && value !== null) return true;
  }
  return false;
}
