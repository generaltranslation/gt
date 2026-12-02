import type { Content } from '@generaltranslation/format';
import {
  ReadonlyConditionStore,
  followConditionStore,
  tellListeners,
  type Hash,
  type Locale,
} from 'gt-i18n/internal';
import { setReadonlyConditionStore } from '../condition-store/singleton-operations';
import { ReactI18nCache } from '../i18n-cache/ReactI18nCache';
import { setReactI18nCache } from '../i18n-cache/singleton-operations';
import { I18nStore } from '../i18n-store/I18nStore';
import { setI18nStore } from '../i18n-store/singleton-operations';
import { initializeI18nConfig } from './i18nConfig';
import type { ReactInitializeGTParams } from './initializeGTSRA';

export type InitializeGTForTestingParams = ReactInitializeGTParams & {
  /** The locale to render. Without it, the source renders in the default locale. */
  locale?: string;
  /** The translations to render, by locale and then by hash, as the app's loader returns them. */
  translations?: Record<Locale, Record<Hash, unknown>>;
};

/**
 * Sets GT up with no provider, so every component, hook and function renders
 * `locale` from `translations`, or the source in the default locale when no
 * locale is given. For the `/testing` entries of the framework packages, as
 * their `initializeGT()`: it keeps what the app's config says about
 * formatting, and ignores the rest, its loader included.
 *
 * It runs the functions given to `onLocaleChange()`, as a provider does in an
 * app. A change made through the condition store does not.
 */
export function initializeGTForTesting({
  defaultLocale,
  customMapping,
  timeZone,
  locale,
  translations = {},
}: InitializeGTForTestingParams = {}): void {
  // Hooks read the store below when there is no provider, as in a client-rendered app.
  initializeI18nConfig(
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
  i18nCache.updateTranslations(
    translations as Record<Locale, Record<Hash, Content>>
  );
  setReactI18nCache(i18nCache);
  setReadonlyConditionStore(
    new ReadonlyConditionStore({ locale: locale ?? defaultLocale })
  );
  setI18nStore(new I18nStore());
  // t and m read the store above, as in an initializeGTSPA() app.
  followConditionStore();
  tellListeners();
}
