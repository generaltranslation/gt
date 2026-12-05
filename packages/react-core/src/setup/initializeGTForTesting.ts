import type { Content } from '@generaltranslation/format';
import type { M } from 'gt-i18n';
import {
  createMessages,
  ReadonlyConditionStore,
  type Hash,
  type Locale,
} from 'gt-i18n/internal';
import {
  getReadonlyConditionStore,
  setReadonlyConditionStore,
} from '../condition-store/singleton-operations';
import { tellListeners } from '../condition-store/publishedConditions';
import { ReactI18nCache } from '../i18n-cache/ReactI18nCache';
import {
  getReactI18nCache,
  setReactI18nCache,
} from '../i18n-cache/singleton-operations';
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

let current:
  | { locale: string; enableI18n: boolean; i18nCache: ReactI18nCache; m: M }
  | undefined;

/**
 * Sets GT up with no provider, so every component, hook and function renders
 * `locale` from `translations`, or the source in the default locale when no
 * locale is given. For the `/testing` entries of the framework packages, as
 * their `initializeGT()`: it keeps what the app's config says about
 * formatting, and ignores the rest, its loader included.
 *
 * It runs the functions given to `onCurrentMessagesChange()`, as a provider
 * does in an app. A change made through the condition store does not.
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
  tellListeners();
}

/**
 * The `getCurrentMessages()` of the `/testing` entries: the same m while the
 * locale, the translation setting and the translations set up are unchanged,
 * and bound to them, as the main entries' one is bound to the provider on
 * screen. It reads the default locale and the time zone from the current
 * setup, so a test reads it again after `initializeGTForTesting()` instead of
 * keeping it.
 */
export function getCurrentMessagesForTesting(): M {
  const conditionStore = getReadonlyConditionStore();
  const locale = conditionStore.getLocale();
  const enableI18n = conditionStore.getEnableI18n();
  const i18nCache = getReactI18nCache();
  if (
    current?.locale === locale &&
    current.enableI18n === enableI18n &&
    current.i18nCache === i18nCache
  ) {
    return current.m;
  }
  const m = createMessages({
    getLocale: () => locale,
    getEnableI18n: () => enableI18n,
    lookupTranslation: (tree, options) =>
      i18nCache.lookupTranslation(options.$locale, tree, options),
  });
  current = { locale, enableI18n, i18nCache, m };
  return m;
}
