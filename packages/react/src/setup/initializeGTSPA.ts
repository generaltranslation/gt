import {
  preloadTranslations,
  I18nStore,
  setI18nStore,
  setReactI18nCache,
  getReadonlyConditionStore,
  initializeI18nConfig,
} from '@generaltranslation/react-core/pure';
import type { I18nConfigParams } from '@generaltranslation/react-core/pure';
import { BrowserI18nCache } from '../i18n-cache/BrowserI18nCache';
import type { BrowserI18nCacheParams } from '../i18n-cache/BrowserI18nCache';
import { syncLiveSwitch } from '../condition-store/BrowserConditionStore';
import {
  createOrUpdateBrowserConditionStore,
  CreateBrowserConditionStoreParams,
} from '../condition-store/createBrowserConditionStore';
import { addRuntimeCredentials } from './runtimeCredentials';

export type InitializeGTSPAParams = I18nConfigParams &
  BrowserI18nCacheParams &
  CreateBrowserConditionStoreParams;

/**
 * Initialize GT for an SPA
 * - i18nCache
 * - conditionStore
 * - i18nStore
 *
 * This is SPA for browser runtime
 *
 * Translations never expire in the browser, so `cacheExpiryTime` is ignored.
 */
export async function initializeGTSPA(config: InitializeGTSPAParams) {
  const runtimeConfig = addRuntimeCredentials(config);
  initializeI18nConfig(runtimeConfig, 'SPA');

  const i18nCache = new BrowserI18nCache({
    ...runtimeConfig,
    // Lookups are synchronous, so an expired locale would render untranslated.
    cacheExpiryTime: null,
  });
  setReactI18nCache(i18nCache);

  createOrUpdateBrowserConditionStore(runtimeConfig);

  const i18nStore = new I18nStore();
  setI18nStore(i18nStore);

  // Block until translations and any spliced slots match the resolved state
  const conditionStore = getReadonlyConditionStore();
  const initialLocale = conditionStore.getLocale();
  const liveSync = syncLiveSwitch({
    locale: initialLocale,
    region: conditionStore.getRegion(),
    enableI18n: conditionStore.getEnableI18n(),
  });
  await Promise.all([
    preloadTranslations(initialLocale),
    liveSync && typeof liveSync === 'object' ? liveSync : undefined,
  ]);
}
