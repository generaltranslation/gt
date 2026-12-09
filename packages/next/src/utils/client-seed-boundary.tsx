'use client';

import * as React from 'react';
import {
  InternalTranslationsSeed,
  useHasProvider,
  useSeededTranslations,
} from '@generaltranslation/react-core/components';

type Translations = Parameters<typeof useSeededTranslations>[0];

// React 18 has no use(), and loads this module without ever rendering a seed.
const use = (seed: Promise<Translations>) =>
  (React as { use: (seed: Promise<Translations>) => Translations }).use(seed);

const PendingSeedsContext = /* @__PURE__ */ React.createContext<
  Promise<Translations>[]
>([]);

/**
 * Gives the client components below it the translations of a page or layout.
 * Under a GTProvider it waits for them, in the boundary that provider already
 * waits in; above every GTProvider it waits for nothing, and the GTProvider
 * below takes them.
 */
export function Client_TranslationsSeed({
  translations,
  children,
}: {
  translations: Promise<Translations>;
  children?: React.ReactNode;
}) {
  const pending = React.useContext(PendingSeedsContext);
  const seeds = React.useMemo(
    () => [...pending, translations],
    [pending, translations]
  );
  if (useHasProvider()) {
    return (
      <InternalTranslationsSeed translations={use(translations)}>
        {children}
      </InternalTranslationsSeed>
    );
  }
  return (
    <PendingSeedsContext.Provider value={seeds}>
      {children}
    </PendingSeedsContext.Provider>
  );
}

/** The translations of a provider, over those of the seeds above it. */
export function useSegmentSeeds(translations: Translations): Translations {
  const pending = React.useContext(PendingSeedsContext);
  const seeds = pending.map(use);
  // A seed resolves to one object for good, so `pending` stands for `seeds`.
  const merged = React.useMemo(() => {
    const layers: Translations = {};
    for (const layer of [...seeds, translations]) {
      for (const locale in layer) {
        layers[locale] = { ...layers[locale], ...layer[locale] };
      }
    }
    return layers;
  }, [pending, translations]);
  return useSeededTranslations(seeds.length ? merged : translations);
}
