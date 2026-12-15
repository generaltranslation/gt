import type { Hash, LocaleKey } from 'gt-i18n/internal';
import { setConditionStore } from '../condition-store/singleton-operations';
import { ReactI18nCache } from '../i18n-cache/ReactI18nCache';
import { setReactI18nCache } from '../i18n-cache/singleton-operations';
import { I18nStore } from '../i18n-store/I18nStore';
import { setI18nStore } from '../i18n-store/singleton-operations';
import {
  setGlobalTranslationsSnapshot,
  type TranslationsSnapshot,
} from '../translations-snapshot/singleton-operations';
import { initializeI18nConfig } from './i18nConfig';
import type { ReactInitializeGTParams } from './initializeGTSRA';

export type InitializeGTForTestingParams = ReactInitializeGTParams & {
  /** The locale to render. Without it, the source renders in the default locale. */
  locale?: string;
  /** The translations to render, by locale and then by hash, as the app's loader returns them. */
  translations?: Record<LocaleKey, Record<Hash, unknown>>;
};

/**
 * Sets GT up with no provider, so every component, hook and function renders
 * `locale` from `translations`, or the source in `defaultLocale` when no
 * locale is given. For the `/testing` entries of the framework packages, as
 * their `initializeGT()`: it keeps what the app's config says about
 * formatting, and ignores the rest, its loader included.
 *
 * @param config - Source locale, formatting options, and the translations to render in tests.
 */
export function initializeGTForTesting(
  config: InitializeGTForTestingParams
): void {
  const {
    defaultLocale,
    customMapping,
    timeZone,
    locale,
    translations = {},
    // oxlint-disable-next-line typescript/no-unnecessary-condition -- Left out from JavaScript, the config gets the error of one with no default locale.
  } = config ?? ({} as InitializeGTForTestingParams);
  // Hooks read the store below when there is no provider, as in a client-rendered app.
  const i18nConfig = initializeI18nConfig(
    {
      defaultLocale,
      locales: locale === undefined ? undefined : [locale],
      customMapping,
      timeZone,
    },
    'SPA'
  );
  const i18nCache = new ReactI18nCache({
    cacheExpiryTime: null,
    cacheUrl: null,
  });
  i18nCache.updateTranslations(translations as TranslationsSnapshot);
  if (process.env.NODE_ENV === 'production') {
    setGlobalTranslationsSnapshot(translations as TranslationsSnapshot);
  }
  setReactI18nCache(i18nCache);
  // One locale for each setup: setLocale() does nothing, and a test sets GT up again to render another.
  const fixedLocale = i18nConfig.resolveSupportedLocale(
    locale ?? defaultLocale
  );
  setConditionStore({ getLocale: () => fixedLocale, setLocale: () => {} });
  setI18nStore(new I18nStore());
}
