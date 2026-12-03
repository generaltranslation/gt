import type { LocaleCandidates } from 'gt-i18n/internal';
import { getI18nConfig } from '@generaltranslation/react-core/pure';
import {
  BrowserConditionStore,
  BrowserConditionStoreParams,
} from './BrowserConditionStore';
import { readBrowserLocale } from './readBrowserLocale';
import { getCookieValue } from './cookies';
import {
  getBrowserConditionStore,
  isBrowserConditionStoreInitialized,
  setBrowserConditionStore,
} from './singleton-operations';

export type CreateBrowserConditionStoreParams = Omit<
  BrowserConditionStoreParams,
  'locale' | 'enableI18n'
> & {
  locale?: LocaleCandidates;
  enableI18n?: boolean;
};

/**
 * Factory to create a BrowserConditionStore for Singleton
 *
 * This exists so we can keep the locale param as required in the constructor
 *
 * Server-provided props are the first candidates for hydration consistency.
 * Cookies fill in missing values to persist state across page reloads.
 *
 * Cookie names come from the I18nConfig singleton so custom names passed to
 * initializeGT() apply here without being threaded through provider props.
 */
export function createOrUpdateBrowserConditionStore(
  config: CreateBrowserConditionStoreParams
) {
  const i18nConfig = getI18nConfig();
  // updateLocale() and the constructor resolve these candidates once.
  const locale = getLocaleCandidates(config, i18nConfig.getLocaleCookieName());
  const region =
    getCookieValue({ cookieName: i18nConfig.getRegionCookieName() }) ||
    config._getRegion?.() ||
    config.region;
  const cookieEnableI18n =
    config.enableI18n === undefined
      ? getCookieValue({ cookieName: i18nConfig.getEnableI18nCookieName() })
      : undefined;
  const enableI18n =
    config.enableI18n ??
    (cookieEnableI18n === undefined
      ? (config._getEnableI18n?.() ?? true)
      : cookieEnableI18n === 'true');

  // The slot can hold another kind of store, as gt-react/testing's, which this replaces.
  if (
    isBrowserConditionStoreInitialized() &&
    'updateLocale' in getBrowserConditionStore()
  ) {
    // This represents an update from server
    const conditionStore = getBrowserConditionStore();
    conditionStore.updateLocale(locale);
    if (region !== undefined) conditionStore.updateRegion(region);
    conditionStore.updateEnableI18n(enableI18n);
    return conditionStore;
  }

  const conditionStore = new BrowserConditionStore({
    ...config,
    locale,
    region,
    enableI18n,
  });
  setBrowserConditionStore(conditionStore);
  return conditionStore;
}

function getLocaleCandidates(
  { _getLocale: getLocale, locale }: CreateBrowserConditionStoreParams,
  localeCookieName: string
): string[] {
  const candidates = [];
  if (locale) {
    candidates.push(...(Array.isArray(locale) ? locale : [locale]));
  }
  if (getLocale) candidates.push(getLocale());
  candidates.push(...readBrowserLocale(localeCookieName));
  return candidates;
}
