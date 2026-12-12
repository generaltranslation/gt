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
  if (locale === getI18nConfig().getDefaultLocale()) return {};

  const loadTranslations = routeCreateTranslationLoader({
    loadTranslations: config.loadTranslations,
    type: getLoadTranslationsType(config),
    remoteTranslationLoaderParams: config,
  });

  // Later updates must leave a custom loader's table alone.
  return copyJson(
    (await loadTranslations(locale)) ?? {}
  ) as TranslationsSnapshot[LocaleKey];
}
