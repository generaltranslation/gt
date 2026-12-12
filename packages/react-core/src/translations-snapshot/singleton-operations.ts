import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { createGlobalSingleton } from 'gt-i18n/internal';
import type { Hash, LocaleKey } from 'gt-i18n/internal';
import type { Content } from '@generaltranslation/format';
import type { TranslationsSnapshotLoaderParams } from './loadTranslationsSnapshot';

export type TranslationsSnapshot = Record<LocaleKey, Record<Hash, Content>>;

const translationsSnapshotSingleton =
  /* @__PURE__ */ createGlobalSingleton<TranslationsSnapshot>({
    namespace: 'reactCore',
    key: 'translationsSnapshot',
    notInitialized: () =>
      createDiagnosticMessage({
        source: '@generaltranslation/react-core',
        severity: 'Error',
        whatHappened:
          'Cannot access TranslationsSnapshot before it is initialized',
        fix: 'Initialize GT before reading translations snapshot.',
      }),
  });

export function getGlobalTranslationsSnapshot(): TranslationsSnapshot {
  return translationsSnapshotSingleton.get();
}
export function setGlobalTranslationsSnapshot(
  snapshot: TranslationsSnapshot
): void {
  translationsSnapshotSingleton.set(snapshot);
}
export function isGlobalTranslationsSnapshotInitialized(): boolean {
  return translationsSnapshotSingleton.isInitialized();
}

/**
 * Adds translations to the global snapshot in place, so lookups that already
 * hold the snapshot read them on their next render.
 */
export function updateGlobalTranslationsSnapshot(
  translations: TranslationsSnapshot
): void {
  if (!isGlobalTranslationsSnapshotInitialized()) {
    setGlobalTranslationsSnapshot({});
  }
  const snapshot = getGlobalTranslationsSnapshot();
  for (const [locale, table] of Object.entries(translations)) {
    snapshot[locale] = { ...snapshot[locale], ...table };
  }
}

type SnapshotLoader = {
  config: TranslationsSnapshotLoaderParams;
  // A provider can supply part of a locale before its loader runs.
  loaded: Set<LocaleKey>;
  pending: Map<LocaleKey, Promise<void>>;
};

const snapshotLoaderSingleton =
  /* @__PURE__ */ createGlobalSingleton<SnapshotLoader>({
    namespace: 'reactCore',
    key: 'translationsSnapshotLoader',
    notInitialized: () =>
      createDiagnosticMessage({
        source: '@generaltranslation/react-core',
        severity: 'Error',
        whatHappened:
          'Cannot load a translations snapshot before GT is initialized',
        fix: 'Initialize GT before loading translations.',
      }),
  });

/** The loader settings of a production client, which creates no i18nCache. */
export function getTranslationsSnapshotLoader(): SnapshotLoader {
  return snapshotLoaderSingleton.get();
}
export function setTranslationsSnapshotLoader(
  params: TranslationsSnapshotLoaderParams
): void {
  setGlobalTranslationsSnapshot({});
  snapshotLoaderSingleton.set({
    config: params,
    loaded: new Set(),
    pending: new Map(),
  });
}
export function isTranslationsSnapshotLoaderInitialized(): boolean {
  return snapshotLoaderSingleton.isInitialized();
}
