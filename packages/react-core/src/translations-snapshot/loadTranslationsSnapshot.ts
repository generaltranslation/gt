import {
  copyJson,
  getI18nConfig,
  getLoadTranslationsType,
  routeCreateTranslationLoader,
  type I18nCacheConstructorParams,
  type LocaleKey,
} from 'gt-i18n/internal';
import type { TranslationsSnapshot } from './singleton-operations';

export type TranslationsSnapshotLoaderParams = Pick<
  I18nCacheConstructorParams,
  'loadTranslations' | 'cacheUrl' | 'projectId' | '_versionId' | '_branchId'
>;

export async function loadTranslationsSnapshot(
  config: TranslationsSnapshotLoaderParams,
  locale: LocaleKey
): Promise<TranslationsSnapshot[LocaleKey]> {
  const snapshot: TranslationsSnapshot[LocaleKey] = Object.create(null);
  if (locale === getI18nConfig().getDefaultLocale()) return snapshot;

  const loadTranslations = routeCreateTranslationLoader({
    loadTranslations: config.loadTranslations,
    type: getLoadTranslationsType(config),
    remoteTranslationLoaderParams: config,
  });

  // Detach the loader's values directly into the table the global snapshot can own.
  const loaded = ((await loadTranslations(locale)) ??
    {}) as TranslationsSnapshot[LocaleKey];
  for (const hash of Object.keys(loaded)) {
    snapshot[hash] = copyJson(loaded[hash]!);
  }
  return snapshot;
}
