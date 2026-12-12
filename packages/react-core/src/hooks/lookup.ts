import { useCallback } from 'react';
import type { Content } from '@generaltranslation/format';
import type {
  TranslateLookup,
  TranslateSnapshot,
} from '../i18n-store/storeTypes';
import type { ProviderTranslations } from '../context/context';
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
  return lookup && lookupSnapshots(snapshot, lookup);
}

function useSnapshotTranslationResolver(): TrackedTranslationResolver {
  const translationsSnapshot = useTranslationsSnapshot();
  return useCallback(
    <T extends Content>(lookup: TranslateLookup<T>) =>
      lookupSnapshots(translationsSnapshot, lookup),
    [translationsSnapshot]
  );
}

/** Reads the provider's translations, then the browser's global snapshot. */
function lookupSnapshots<T extends Content>(
  translationsSnapshot: ProviderTranslations,
  lookup: TranslateLookup<T>
): TranslateSnapshot<T> {
  if (translationsSnapshot === null) return undefined;
  const translation = lookupTranslation(translationsSnapshot, lookup);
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
