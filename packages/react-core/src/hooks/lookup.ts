import { useCallback } from 'react';
import type { Content } from '@generaltranslation/format';
import type {
  TranslateLookup,
  TranslateSnapshot,
} from '../i18n-store/storeTypes';
import { useGTContext, type ProviderTranslations } from '../context/context';
import { useTranslationsSnapshot } from '../i18n-store/useI18nStore';
import { lookupTranslation } from '../i18n-store/utils/translations';
import {
  getGlobalTranslationsSnapshot,
  isGlobalTranslationsSnapshotInitialized,
} from '../translations-snapshot/singleton-operations';
import {
  type TrackedTranslationResolver,
  useTrackedTranslationResolver,
} from './external-store/useTrackedTranslationResolver';

export function useLookup<T extends Content>(
  lookup: TranslateLookup<T> | undefined
): TranslateSnapshot<T> {
  const snapshot = useTranslationsSnapshot();
  const lazy = useGTContext()?.lazyTranslations;
  return lookup && lookupSnapshots(snapshot, lookup, lazy?.snapshot);
}

function useSnapshotTranslationResolver(): TrackedTranslationResolver {
  const translationsSnapshot = useTranslationsSnapshot();
  const lazy = useGTContext()?.lazyTranslations;
  return useCallback(
    <T extends Content>(lookup: TranslateLookup<T>) =>
      lookupSnapshots(translationsSnapshot, lookup, lazy?.snapshot),
    [translationsSnapshot, lazy]
  );
}

/** Reads the provider's translations, then its scoped fallback or the browser's global snapshot. */
function lookupSnapshots<T extends Content>(
  translationsSnapshot: ProviderTranslations,
  lookup: TranslateLookup<T>,
  lazy: ProviderTranslations | undefined
): TranslateSnapshot<T> {
  if (translationsSnapshot === null) return undefined;
  const translation = lookupTranslation(translationsSnapshot, lookup);
  if (lazy) return translation ?? lookupTranslation(lazy, lookup);
  if (translation != null || !isGlobalTranslationsSnapshotInitialized()) {
    return translation;
  }
  const globalSnapshot = getGlobalTranslationsSnapshot();
  return globalSnapshot === translationsSnapshot
    ? translation
    : lookupTranslation(globalSnapshot, lookup);
}

/**
 * Production reads only the translations snapshot, so the I18nStore and dev
 * hot reload stay out of production bundles.
 */
export const useTranslationResolver: typeof useTrackedTranslationResolver =
  process.env.NODE_ENV === 'production'
    ? useSnapshotTranslationResolver
    : useTrackedTranslationResolver;
