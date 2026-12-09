import { createGlobalSingleton } from 'gt-i18n/internal';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  type Context,
  type ReactNode,
} from 'react';
import { getGTContext, type TranslationsSnapshot } from './context';

type InternalTranslationsSeedProps = {
  children?: ReactNode;
  translations: TranslationsSnapshot;
};

const seededTranslationsContextSingleton = createGlobalSingleton<
  Context<TranslationsSnapshot | undefined>
>({
  namespace: 'reactCore',
  key: 'seededTranslationsContext',
  notInitialized: () =>
    createDiagnosticMessage({
      source: '@generaltranslation/react-core',
      severity: 'Error',
      whatHappened:
        'Cannot read the seeded translations context before it has been initialized',
      why: 'the internal seeded translations context singleton is unavailable',
    }),
});

if (!seededTranslationsContextSingleton.isInitialized()) {
  seededTranslationsContextSingleton.set(
    createContext<TranslationsSnapshot | undefined>(undefined)
  );
}

const GTContext = getGTContext();
const SeededTranslationsContext = seededTranslationsContextSingleton.get();

function mergeTranslations(
  base: TranslationsSnapshot,
  layer: TranslationsSnapshot
): TranslationsSnapshot {
  const merged = { ...base };
  for (const locale in layer) {
    merged[locale] = { ...base[locale], ...layer[locale] };
  }
  return merged;
}

/**
 * Adds translations to those of the provider above it, and to those of a
 * provider below it that takes them from useSeededTranslations().
 */
export function InternalTranslationsSeed({
  children,
  translations,
}: InternalTranslationsSeedProps) {
  const parent = useContext(GTContext);
  const seededTranslations = useSeededTranslations(translations);
  const value = useMemo(
    () =>
      parent && {
        ...parent,
        translationsSnapshot: mergeTranslations(
          parent.translationsSnapshot,
          translations
        ),
      },
    [parent, translations]
  );

  useEffect(() => {
    parent?.i18nStore.updateTranslations(translations);
  }, [parent, translations]);

  const seeded = (
    <SeededTranslationsContext.Provider value={seededTranslations}>
      {children}
    </SeededTranslationsContext.Provider>
  );
  return value ? (
    <GTContext.Provider value={value}>{seeded}</GTContext.Provider>
  ) : (
    seeded
  );
}

/** Whether a provider above gives its translations to the components here. */
export function useHasProvider(): boolean {
  return useContext(GTContext) !== undefined;
}

/** The translations of a provider, over those of the seeds above it. */
export function useSeededTranslations(
  translations: TranslationsSnapshot
): TranslationsSnapshot {
  const seededTranslations = useContext(SeededTranslationsContext);
  return useMemo(
    () =>
      seededTranslations
        ? mergeTranslations(seededTranslations, translations)
        : translations,
    [seededTranslations, translations]
  );
}
