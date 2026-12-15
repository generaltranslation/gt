'use client';

import * as React from 'react';
import type { Content } from '@generaltranslation/format';
import {
  GtInternalFallbackSegment,
  useHasProvider,
} from '@generaltranslation/react-core/components';
import {
  getReactI18nCache,
  updateGlobalTranslationsSnapshot,
} from '@generaltranslation/react-core/pure';
import {
  createGlobalSingleton,
  type Hash,
  type LocaleKey,
} from 'gt-i18n/internal';
import { GTSegment } from 'gt-react';
import { createGtNextDiagnostic } from '../errors/diagnostics';
import { use } from './use';

/** The translations the build placed with a page or layout, in the locale it renders. */
export type SegmentSeed = {
  locale: string;
  translations: Record<Hash, Content>;
};

type Translations = Record<LocaleKey, Record<Hash, Content>>;

const pendingSeedsContextSingleton = /* @__PURE__ */ createGlobalSingleton<
  React.Context<Promise<SegmentSeed>[]>
>({
  namespace: 'gtNext',
  key: 'pendingSeedsContext',
  notInitialized: () =>
    createGtNextDiagnostic({
      severity: 'Error',
      whatHappened:
        'Cannot read the pending seeds context before it has been initialized',
    }),
});

// One context for the ESM and CommonJS builds of gt-next, as react-core's GTContext is.
function getPendingSeedsContext(): React.Context<Promise<SegmentSeed>[]> {
  if (!pendingSeedsContextSingleton.isInitialized()) {
    pendingSeedsContextSingleton.set(
      React.createContext<Promise<SegmentSeed>[]>([])
    );
  }
  return pendingSeedsContextSingleton.get();
}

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
  const PendingSeedsContext = getPendingSeedsContext();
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
  const Segment =
    process.env._GENERALTRANSLATION_EXPLICIT_SEGMENTS === 'true'
      ? GtInternalFallbackSegment
      : GTSegment;
  // A host above the segment that renders an element made here, like a toast,
  // falls back to the global snapshot (the cache in development), which a
  // child's effect may read before a passive effect here would run.
  React.useLayoutEffect(() => {
    if (process.env.NODE_ENV === 'production') {
      updateGlobalTranslationsSnapshot({ [locale]: translations });
    } else {
      getReactI18nCache().updateTranslations({ [locale]: translations });
    }
  }, [locale, translations]);
  return (
    <Segment locale={locale} translations={translations}>
      {children}
    </Segment>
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
  const pending = React.useContext(getPendingSeedsContext());
  // React 18 Pages Router has no use(). Even an empty array validates its map callback.
  const seeds =
    translations === undefined || pending.length === 0 ? [] : pending.map(use);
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
