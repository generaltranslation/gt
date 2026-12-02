import type { Content } from '@generaltranslation/format';
import { setWritableConditionStore } from '../condition-store/singleton-operations';
import { WritableConditionStore } from '../condition-store/WritableConditionStore';
import { I18nCache } from '../i18n-cache/I18nCache';
import { setI18nCache } from '../i18n-cache/singleton-operations';
import type {
  Hash,
  Locale,
} from '../i18n-cache/translations-manager/TranslationsCache';
import { initializeI18nConfig } from '../i18n-config/singleton-operations';
import {
  followConditionStore,
  tellListeners,
} from '../condition-store/currentConditions';
import type { InitializeGTParams } from './initializeGT';

export type InitializeGTForTestingParams = InitializeGTParams & {
  /** The translations to render, by locale and then by hash, as the app's loader returns them. */
  translations?: Record<Locale, Record<Hash, unknown>>;
};

/**
 * The `initializeGT()` of `gt-i18n/testing`. It sets GT up before it returns,
 * so `t` and `m` render `locale` from `translations`, or the source in the
 * default locale when no locale is given, and `setLocale()` changes to any
 * locale the app lists or that has translations here. It keeps the app's
 * locales, how it matches them and what its config says about formatting,
 * and ignores the rest, its loader included.
 */
export async function initializeGTForTesting({
  defaultLocale,
  locales = [],
  customMapping,
  timeZone,
  localeMatcher,
  locale,
  translations = {},
}: InitializeGTForTestingParams = {}): Promise<void> {
  const catalogs = translations as Record<Locale, Record<Hash, Content>>;
  initializeI18nConfig({
    defaultLocale,
    // A locale that has a catalog is one the test can render, whatever the app lists.
    locales: locales.concat(Object.keys(catalogs)),
    customMapping,
    timeZone,
    localeMatcher,
  });
  const i18nCache = new I18nCache({
    cacheExpiryTime: null,
    cacheUrl: null,
    loadTranslations: async (requested) => catalogs[requested] ?? {},
  });
  // Held from the start, so the starting locale renders with no load to wait for.
  i18nCache.updateTranslations(catalogs);
  setI18nCache(i18nCache);
  setWritableConditionStore(new WritableConditionStore({ locale }));
  followConditionStore();
  tellListeners();
}
