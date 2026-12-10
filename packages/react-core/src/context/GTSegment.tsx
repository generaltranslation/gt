import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import type { Hash } from 'gt-i18n/internal';
import type { Content } from '@generaltranslation/format';
import { useContext, useMemo, type ReactNode } from 'react';
import { getGTContext } from './context';

export type GTSegmentProps = {
  children?: ReactNode;
  /** The locale the translations are for. They are ignored while the provider renders another. */
  locale: string;
  /** Translations for this part of the app, by hash, added for its children to those its provider and any outer segment hold. */
  translations: Record<Hash, Content>;
};

const GTContext = getGTContext();

/** Its translations reach only its children, never the shared cache, where a part of the page that the server rendered without them would find them while it hydrates. */
export function GTSegment({ locale, translations, children }: GTSegmentProps) {
  const parent = useContext(GTContext);
  if (!locale) throw new Error(missingLocaleError);
  if (!parent) throw new Error(missingProviderError);
  const value = useMemo(
    () =>
      locale === parent.locale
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
  return <GTContext.Provider value={value}>{children}</GTContext.Provider>;
}

const missingLocaleError = createDiagnosticMessage({
  source: '@generaltranslation/react-core',
  severity: 'Error',
  whatHappened: '<GTSegment> was rendered without a locale',
  fix: "Render <GTSegment> from a server component, such as the route's layout.tsx, which passes the request locale",
});

const missingProviderError = createDiagnosticMessage({
  source: '@generaltranslation/react-core',
  severity: 'Error',
  whatHappened: '<GTSegment> was rendered outside a <GTProvider>',
  fix: 'Render <GTSegment> inside the <GTProvider> whose translations it adds to',
});
