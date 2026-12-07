import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import type { Hash, Locale } from 'gt-i18n/internal';
import type { Content } from '@generaltranslation/format';
import { useContext, useMemo, type ReactNode } from 'react';
import { getGTContext } from './context';

export type GTSegmentProps = {
  children?: ReactNode;
  /** The locale the translations are for. They are used only while the provider renders this locale. */
  locale: Locale;
  /** Translations for this part of the app, by hash, added to the ones its provider and any outer segment hold. */
  translations: Record<Hash, Content>;
};

const GTContext = getGTContext();

/**
 * Adds translations for part of an app, such as one route, to those its
 * `<GTProvider>` holds. A provider can then send only what every page needs,
 * and each part of the app adds its own. Only its children read them: they
 * are not written to the shared cache, where a part of the page that the
 * server rendered without them would find them while it hydrates.
 */
export function GTSegment({ locale, translations, children }: GTSegmentProps) {
  const parent = useContext(GTContext);
  if (!parent) throw new Error(missingProviderError);
  const parentSnapshot = parent.translationsSnapshot;
  const translationsSnapshot = useMemo(
    () => ({
      ...parentSnapshot,
      [locale]: { ...parentSnapshot[locale], ...translations },
    }),
    [parentSnapshot, locale, translations]
  );
  const value = useMemo(
    () => ({ ...parent, translationsSnapshot }),
    [parent, translationsSnapshot]
  );

  return <GTContext.Provider value={value}>{children}</GTContext.Provider>;
}

const missingProviderError = createDiagnosticMessage({
  source: '@generaltranslation/react-core',
  severity: 'Error',
  whatHappened: '<GTSegment> was rendered outside a <GTProvider>',
  fix: 'Render <GTSegment> inside the <GTProvider> whose translations it adds to.',
});
