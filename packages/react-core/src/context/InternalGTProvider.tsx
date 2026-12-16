import { useEffect, useLayoutEffect, useMemo, type ReactNode } from 'react';
import type { TranslationsSnapshot } from '../translations-snapshot/singleton-operations';
import type { I18nStore } from '../i18n-store/I18nStore';
import { getGTContext, type ProviderTranslations } from './context';
import type { OnMissingTranslation } from '../hooks/utils/missing-translation';

export type InternalGTProviderProps = {
  /** Subtree rendered inside the provider. */
  children?: ReactNode;
  /** Preloaded translation snapshot keyed by locale, or null while source-only. */
  translations: ProviderTranslations;
  /** Active BCP 47 locale for this render. */
  locale: string;
  /** Callback that updates the active locale. */
  setLocale: (locale: string) => void;
  i18nStore?: I18nStore;
  /** Callback invoked when a message lookup misses in the provided translations snapshot. */
  onMissingTranslation?: OnMissingTranslation;
};

// ===== Component ===== //
const GTContext = getGTContext();

// A layout effect runs before the passive effects of the components below, so a child's effect that calls getGT() finds what this provider set up. On a server it would only warn, and nothing reads it there.
export const useEffectBeforeChildren =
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
  setLocale,
  ...devOnly
}: InternalGTProviderProps) {
  const devContext = useDevContext(devOnly, translations);
  const value = useMemo(
    () => ({
      translationsSnapshot: translations,
      getServerCatalog:
        typeof window === 'undefined' ? createCatalogReader() : undefined,
      locale,
      setLocale,
      ...devContext,
    }),
    [translations, locale, setLocale, devContext]
  );

  return <GTContext.Provider value={value}>{children}</GTContext.Provider>;
}

// Keep one promise per server render so Suspense retries and sibling scopes share even a zero-TTL load.
function createCatalogReader() {
  let pending: Promise<TranslationsSnapshot[string]> | undefined;
  return (load: () => Promise<TranslationsSnapshot[string]>) =>
    (pending ??= load());
}

type DevContext = Pick<
  InternalGTProviderProps,
  'i18nStore' | 'onMissingTranslation'
>;

function useDevContextDev(
  { i18nStore, onMissingTranslation }: DevContext,
  translations: ProviderTranslations
): DevContext {
  // Update cache with data from server, do not emit events
  useEffectBeforeChildren(() => {
    if (translations !== null) i18nStore?.updateTranslations(translations);
  }, [translations, i18nStore]);
  return useMemo(
    () => ({ i18nStore, onMissingTranslation }),
    [i18nStore, onMissingTranslation]
  );
}

const noDevContext: DevContext = {};

// Statically chosen so production bundles leave out dev hot reload.
const useDevContext: typeof useDevContextDev =
  process.env.NODE_ENV === 'production' ? () => noDevContext : useDevContextDev;
