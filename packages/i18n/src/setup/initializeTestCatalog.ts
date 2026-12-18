import type { Content } from '@generaltranslation/format';
import { I18nCache } from '../i18n-cache/I18nCache';
import { setI18nCache } from '../i18n-cache/singleton-operations';
import { initializeI18nConfig } from '../i18n-config/singleton-operations';
import type { InitializeGTParams } from './initializeGT';

type TestCatalogParams = InitializeGTParams & {
  translations?: Record<string, Record<string, unknown>>;
};

/** The testing entries take the app's options but never run its loader or read its credentials. */
export function initializeTestCatalog(config: TestCatalogParams) {
  const {
    defaultLocale,
    customMapping,
    timeZone,
    locale,
    locales,
    localeMatcher,
    translations = {},
  } = config;
  const settings = initializeI18nConfig({
    defaultLocale,
    customMapping,
    timeZone,
    localeMatcher,
    locales: locales ?? (typeof locale === 'string' ? [locale] : locale),
  });
  const cache = new I18nCache({ cacheExpiryTime: null, cacheUrl: null });
  const snapshot = translations as Record<string, Record<string, Content>>;
  cache.updateTranslations(snapshot);
  setI18nCache(cache);
  return {
    locale: settings.resolveSupportedLocale(locale),
    translations: snapshot,
  };
}
