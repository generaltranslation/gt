import type { Hash } from 'gt-i18n/internal';
import type { Content } from '@generaltranslation/format';
import { useMemo, type ReactNode } from 'react';
import { getGTContext, useGTContext } from './context';

export type GTSegmentProps = {
  children?: ReactNode;
  /** The locale the translations are for. They are ignored while the provider renders another. */
  locale: string;
  /** Translations for this part of the app, by hash, added for its children to those its provider and any outer segment hold. */
  translations: Record<Hash, Content>;
};

const GTContext = getGTContext();

/** Its translations reach only its children, never the shared cache, where a part of the page that the server rendered without them would find them while it hydrates. */
export function GTSegment(props: GTSegmentProps) {
  return useSegment(props, false);
}

/** Inferred translations fill gaps in a parent catalog. A manual override wins in either nesting order. */
export function GtInternalFallbackSegment(props: GTSegmentProps) {
  return useSegment(props, true);
}

function useSegment(
  { locale, translations, children }: GTSegmentProps,
  fallback: boolean
) {
  const parent = useGTContext();
  const value = useMemo(
    () =>
      parent && parent.translationsSnapshot !== null && locale === parent.locale
        ? {
            ...parent,
            translationsSnapshot: {
              ...parent.translationsSnapshot,
              [locale]: fallback
                ? { ...translations, ...parent.translationsSnapshot[locale] }
                : { ...parent.translationsSnapshot[locale], ...translations },
            },
          }
        : parent,
    [parent, locale, translations, fallback]
  );
  return value ? (
    <GTContext.Provider value={value}>{children}</GTContext.Provider>
  ) : (
    children
  );
}
