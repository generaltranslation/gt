import type { LocaleCandidates } from 'gt-i18n/internal';
import {
  getConditionStore,
  getI18nConfig,
  isConditionStoreInitialized,
  setConditionStore,
} from '@generaltranslation/react-core/pure';
import {
  BrowserConditionStore,
  BrowserConditionStoreParams,
} from './BrowserConditionStore';
import { readBrowserLocale } from './readBrowserLocale';

export type CreateBrowserConditionStoreParams = Omit<
  BrowserConditionStoreParams,
  'locale'
> & {
  locale?: LocaleCandidates;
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
  // updateLocale() and the constructor resolve these candidates once.
  const locale = getLocaleCandidates(config);

  // The slot can hold another kind of store, as gt-react/testing's, which this replaces.
  const existing = isConditionStoreInitialized()
    ? getConditionStore()
    : undefined;
  if (existing && 'updateLocale' in existing) {
    // This represents an update from server
    const conditionStore = existing as BrowserConditionStore;
    conditionStore.updateLocale(locale);
    return conditionStore;
  }

  const conditionStore = new BrowserConditionStore({
    ...config,
    locale,
  });
  setConditionStore(conditionStore);
  return conditionStore;
}

function getLocaleCandidates({
  _getLocale: getLocale,
  locale,
}: CreateBrowserConditionStoreParams): string[] {
  const candidates = [];
  if (locale) {
    candidates.push(...(Array.isArray(locale) ? locale : [locale]));
  }
  if (getLocale) candidates.push(getLocale());
  candidates.push(...readBrowserLocale(getI18nConfig().getLocaleCookieName()));
  return candidates;
}
