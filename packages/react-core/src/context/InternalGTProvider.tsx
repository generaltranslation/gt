import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import { I18nStore } from '../i18n-store/I18nStore';
import type { Locale, Hash } from 'gt-i18n/internal';
import type { Content } from '@generaltranslation/format';
import { getGTContext } from './context';
import {
  publishConditions,
  type Published,
} from '../condition-store/publishedConditions';
import { getLiveSwitch } from '../hooks/condition-store';
import type { OnMissingTranslation } from '../hooks/utils/missing-translation';

export type InternalGTProviderProps = {
  children?: ReactNode;
  // For streaming translations to server
  translations: Record<Locale, Record<Hash, Content>>;
  locale: string;
  region: string | undefined;
  enableI18n: boolean;
  setLocale: (locale: string) => void;
  setRegion: (region: string | undefined) => void;
  setEnableI18n: (enabled: boolean) => void;
  i18nStore: I18nStore;
  // Custom override missing translation behavior for dev hot reload
  onMissingTranslation?: OnMissingTranslation;
  syncLiveKey?: string;
};

// ===== Component ===== //
const GTContext = getGTContext();

// A layout effect runs before the passive effects of the components below, so a child's effect that calls getGT() finds this provider's translations in the cache. On a server it would only warn, and nothing reads them there.
const useEffectBeforeChildren =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;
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
  region,
  enableI18n,
  setLocale,
  setRegion,
  setEnableI18n,
  i18nStore,
  onMissingTranslation,
  syncLiveKey,
}: InternalGTProviderProps) {
  const value = useMemo(
    () => ({
      translationsSnapshot: translations,
      i18nStore,
      locale,
      region,
      enableI18n,
      setLocale,
      setRegion,
      setEnableI18n,
      onMissingTranslation,
    }),
    [
      translations,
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
  useEffectBeforeChildren(() => {
    i18nStore.updateTranslations(translations);
  }, [translations, i18nStore]);

  // A provider inside another covers part of the app, so only the outer one answers for it.
  const nested = useContext(GTContext) !== undefined;
  const lastLiveKeyRef = useRef(syncLiveKey);
  useEffect(() => {
    if (syncLiveKey === undefined || lastLiveKeyRef.current === syncLiveKey) {
      return;
    }
    lastLiveKeyRef.current = syncLiveKey;
    if (!nested) {
      void getLiveSwitch()?.r?.({ locale, region, enableI18n });
    }
  }, [syncLiveKey, nested, locale, region, enableI18n]);

  return (
    <GTContext.Provider value={value}>
      {nested ? null : (
        <PublishConditions
          locale={locale}
          enableI18n={enableI18n}
          translations={translations}
          i18nStore={i18nStore}
        />
      )}
      {children}
    </GTContext.Provider>
  );
}

// Rendered before the children, so its layout effect runs before theirs, and a root made with createRoot or hydrateRoot releases it while Suspense hides the provider: getGT(), getMessages() and getCurrentMessages() run outside the component tree.
function PublishConditions({
  locale,
  enableI18n,
  translations,
  i18nStore,
}: Published) {
  useEffectBeforeChildren(
    () => publishConditions({ locale, enableI18n, translations, i18nStore }),
    [locale, enableI18n, translations, i18nStore]
  );
  return null;
}
