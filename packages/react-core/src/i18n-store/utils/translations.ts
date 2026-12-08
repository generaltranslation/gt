import {
  getI18nConfig,
  hashContent,
  lookupSource,
  type CreateGTParams,
  type Hash,
  type LocaleKey,
} from 'gt-i18n/internal';
import type { Content } from '@generaltranslation/format';
import type { TranslateLookup, TranslateSnapshot } from '../storeTypes';

export function lookupTranslation<T extends Content>(
  translationsSnapshot: Record<LocaleKey, Record<Hash, Content>> | undefined,
  lookup: TranslateLookup<T>
): TranslateSnapshot<T> {
  const localeTranslations = translationsSnapshot?.[lookup.locale];
  // Early return to skip hash calculation when the locale has no loaded catalog.
  if (!localeTranslations) return undefined;
  const hash =
    lookup.options.$_hash ?? hashContent(lookup.content, lookup.options);
  return localeTranslations[hash] as TranslateSnapshot<T>;
}

// Whether a catalog has entries. A provider's catalogs are replaced, never changed in place, so each is counted once and not on every render.
const hasEntries = new WeakMap<object, boolean>();

/** Whether a provider holds an entry for `locale`. Ask only for the default locale, whose catalog is empty unless it was given: counting a full one takes time. */
function holdsEntries(
  translationsSnapshot: Record<LocaleKey, Record<Hash, Content>>,
  locale: LocaleKey
): boolean {
  const translations = translationsSnapshot[locale];
  if (!translations) return false;
  let found = hasEntries.get(translations);
  if (found === undefined) {
    found = Object.keys(translations).length > 0;
    hasEntries.set(translations, found);
  }
  return found;
}

/**
 * The lookup of a t or an m under a provider. In the default locale a message
 * is its own entry unless the provider was given one, so there it is the
 * source lookup, for which nothing is asked and no message is hashed. Only
 * the default locale's catalog is counted, which is empty unless it was given.
 */
export function lookupUnderProvider(
  locale: LocaleKey,
  translationsSnapshot: Record<LocaleKey, Record<Hash, Content>>,
  lookupTranslation: NonNullable<CreateGTParams['lookupTranslation']>
): NonNullable<CreateGTParams['lookupTranslation']> {
  return locale === getI18nConfig().getDefaultLocale() &&
    !holdsEntries(translationsSnapshot, locale)
    ? lookupSource
    : lookupTranslation;
}
