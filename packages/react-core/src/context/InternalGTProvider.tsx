import { useContext, useEffect, useMemo, type ReactNode } from 'react';
import { I18nStore } from '../i18n-store/I18nStore';
import type { LocaleKey, Hash } from 'gt-i18n/internal';
import type { Content } from '@generaltranslation/format';
import {
  getGTContext,
  getSeededTranslationsContext,
  mergeTranslations,
} from './context';
import type { OnMissingTranslation } from '../hooks/utils/missing-translation';

export type InternalGTProviderProps = {
  children?: ReactNode;
  // For streaming translations to server
  translations: Record<LocaleKey, Record<Hash, Content>>;
  locale: string;
  setLocale: (locale: string) => void;
  i18nStore: I18nStore;
  // Custom override missing translation behavior for dev hot reload
  onMissingTranslation?: OnMissingTranslation;
};

// ===== Component ===== //
const GTContext = getGTContext();
const SeededTranslationsContext = getSeededTranslationsContext();
/**
 * - Shared provider logic btwn client and server providers
 * - This is not userfacing, it should be wrapped in a userfacing provider with runtime-specific logic
 * - Locale and translations are required
 *
 * TODO: selectively filter to only pass new translations to client for dev hot reload
 * TODO: rename parent directory to "/provider" (separate PR)
 */
export function InternalGTProvider({
  children,
  translations,
  locale,
  setLocale,
  i18nStore,
  onMissingTranslation,
}: InternalGTProviderProps) {
  const seededTranslations = useContext(SeededTranslationsContext);
  const translationsSnapshot = useMemo(
    () =>
      seededTranslations
        ? mergeTranslations(seededTranslations, translations)
        : translations,
    [seededTranslations, translations]
  );
  const value = useMemo(
    () => ({
      translationsSnapshot,
      i18nStore,
      locale,
      setLocale,
      onMissingTranslation,
    }),
    [
      translationsSnapshot,
      i18nStore,
      locale,
      region,
      enableI18n,
      setLocale,
      setRegion,
      setEnableI18n,
      onMissingTranslation,
    ]
  );

  // Update cache with data from server, do not emit events
  useEffect(() => {
    i18nStore.updateTranslations(translationsSnapshot);
  }, [translationsSnapshot, i18nStore]);

  return <GTContext.Provider value={value}>{children}</GTContext.Provider>;
}
