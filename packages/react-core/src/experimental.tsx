'use client';

import type { Hash } from 'gt-i18n/internal/types';
import type { Translation } from 'gt-i18n/types';
import { useMemo, type ReactNode } from 'react';
import { getGTContext, useGTContext } from './context/context';

export type GTSegmentProps = {
  children?: ReactNode;
  /** Only applies while the provider renders this locale. */
  locale: string;
  translations: Record<Hash, Translation>;
};

const GTContext = getGTContext();

/** Layers translations over the nearest provider or segment without writing to the shared cache. */
export function GTSegment({
  locale,
  translations,
  children,
}: GTSegmentProps): ReactNode {
  const parent = useGTContext();
  const value = useMemo(() => {
    if (!parent || parent.locale !== locale) return parent;
    return {
      ...parent,
      translationsSnapshot: {
        ...parent.translationsSnapshot,
        [locale]: { ...parent.translationsSnapshot?.[locale], ...translations },
      },
    };
  }, [parent, locale, translations]);

  return value ? (
    <GTContext.Provider value={value}>{children}</GTContext.Provider>
  ) : (
    children
  );
}
