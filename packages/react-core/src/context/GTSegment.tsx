import type { Hash } from 'gt-i18n/internal';
import type { Content } from '@generaltranslation/format';
import { useMemo, type ReactNode } from 'react';
import { getGTContext, useGTContext } from './context';

export type GTSegmentProps = {
  /** React subtree that receives the segment's scoped translations. */
  children?: ReactNode;
  /** The locale the translations are for. They are ignored while the provider renders another. */
  locale: string;
  /** Translations for this part of the app, by hash, added for its children to those its provider and any outer segment hold. */
  translations: Record<Hash, Content>;
};

const GTContext = getGTContext();

/** Its translations reach only its children, never the shared cache, where a part of the page that the server rendered without them would find them while it hydrates. */
export function GTSegment({ locale, translations, children }: GTSegmentProps) {
  const parent = useGTContext();
  const value = useMemo(
    () =>
      parent && parent.translationsSnapshot !== null && locale === parent.locale
        ? {
            ...parent,
            translationsSnapshot: {
              ...parent.translationsSnapshot,
              [locale]: {
                ...parent.translationsSnapshot[locale],
                ...translations,
              },
            },
          }
        : parent,
    [parent, locale, translations]
  );
  return value ? (
    <GTContext.Provider value={value}>{children}</GTContext.Provider>
  ) : (
    children
  );
}
