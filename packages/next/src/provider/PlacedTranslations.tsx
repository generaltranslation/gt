import type { ReactNode } from 'react';
import type { Content } from '@generaltranslation/format';
import { getReactI18nCache } from '@generaltranslation/react-core/pure';
import { getI18nConfig, type Hash } from 'gt-i18n/internal';
import { getLocale } from '../request/getLocale';
import {
  Client_TranslationsSeed,
  type SegmentSeed,
} from '../utils/client-seed-boundary';
import { getPageHashes } from './splitTranslations';

// The lookup of a catalog that failed to load returns the content it is given.
const FAILED_LOAD: Content = [];

export type PlacedTranslationsProps = {
  /** The id the SWC plugin gives the page or layout it wraps. */
  id: string;
  /** The file the SWC plugin wrapped, which the build matches to its entry. */
  file?: string;
  children?: ReactNode;
};

/**
 * Sends the client components of a page or layout the translations the build
 * placed with it instead of with the root GTProvider.
 */
export function PlacedTranslations({ id, children }: PlacedTranslationsProps) {
  const hashes = getPageHashes(id);
  if (!hashes) return children;
  // Not awaited: the client seed waits for the request's locale only where a
  // GTProvider already does, so this never blocks a prerender of its own.
  return (
    <Client_TranslationsSeed seed={findPlacedTranslations(hashes)}>
      {children}
    </Client_TranslationsSeed>
  );
}

async function findPlacedTranslations(hashes: Hash[]): Promise<SegmentSeed> {
  const locale = await getLocale();
  if (!getI18nConfig().requiresTranslation({ locale })) {
    return { locale, translations: {} };
  }
  const lookupTranslation =
    await getReactI18nCache().getLookupTranslation(locale);
  const translations: Record<Hash, Content> = {};
  for (const hash of hashes) {
    const translation = lookupTranslation(FAILED_LOAD, {
      $_hash: hash,
      $format: 'JSX',
    });
    if (translation !== undefined && translation !== FAILED_LOAD) {
      translations[hash] = translation;
    }
  }
  return { locale, translations };
}
