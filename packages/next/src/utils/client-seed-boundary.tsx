'use client';

import * as React from 'react';
import type { Content } from '@generaltranslation/format';
import { useHasProvider } from '@generaltranslation/react-core/components';
import { getReactI18nCache } from '@generaltranslation/react-core/pure';
import type { Hash, LocaleKey } from 'gt-i18n/internal';
import { GTSegment } from 'gt-react';

/** The translations the build placed with a page or layout, in the locale it renders. */
export type SegmentSeed = {
  locale: string;
  translations: Record<Hash, Content>;
};

type Translations = Record<LocaleKey, Record<Hash, Content>>;

// React 18 has no use(), and loads this module without ever rendering a seed.
const use = (seed: Promise<SegmentSeed>) =>
  (
    React as unknown as {
      use: (seed: Promise<SegmentSeed>) => SegmentSeed;
    }
  ).use(seed);

const PendingSeedsContext = /* @__PURE__ */ React.createContext<
  Promise<SegmentSeed>[]
>([]);

/**
 * Gives the client components below it the translations of a page or layout.
 * Under a GTProvider it waits for them, in the boundary that provider already
 * waits in; above every GTProvider it waits for nothing. A GTProvider below
 * it, at any depth, takes them through useSegmentSeeds().
 */
export function Client_TranslationsSeed({
  seed,
  children,
}: {
  seed: Promise<SegmentSeed>;
  children?: React.ReactNode;
}) {
  const pending = React.useContext(PendingSeedsContext);
  const seeds = React.useMemo(() => [...pending, seed], [pending, seed]);
  const hasProvider = useHasProvider();
  return (
    <PendingSeedsContext.Provider value={seeds}>
      {hasProvider ? (
        <SeedSegment seed={seed}>{children}</SeedSegment>
      ) : (
        children
      )}
    </PendingSeedsContext.Provider>
  );
}

function SeedSegment({
  seed,
  children,
}: {
  seed: Promise<SegmentSeed>;
  children?: React.ReactNode;
}) {
  const { locale, translations } = use(seed);
  // An element made here and rendered by a host above the segment, like a
  // toast, reads the host's provider, which falls back to this cache.
  React.useEffect(() => {
    getReactI18nCache().updateTranslations({ [locale]: translations });
  }, [locale, translations]);
  return (
    <GTSegment locale={locale} translations={translations}>
      {children}
    </GTSegment>
  );
}

/**
 * The translations a provider was given, over those the seeds above it hold
 * in its locale. A provider given none loads its own, and waits for no seed.
 */
export function useSegmentSeeds<Given extends Translations | undefined>(
  locale: string | undefined,
  translations: Given
): Given {
  const pending = React.useContext(PendingSeedsContext);
  const seeds = translations === undefined ? [] : pending.map(use);
  // A seed resolves to one object for good, so `pending` stands for `seeds`.
  return React.useMemo(() => {
    const seeded = seeds.filter((seed) => seed.locale === locale);
    if (translations === undefined || locale === undefined || !seeded.length) {
      return translations;
    }
    return {
      ...translations,
      [locale]: Object.assign(
        {},
        ...seeded.map((seed) => seed.translations),
        translations[locale]
      ),
    };
  }, [pending, locale, translations]);
}
