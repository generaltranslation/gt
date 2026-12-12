// Hook-free helpers that can be shared by React runtime entrypoints and RSC
// entrypoints. Do not export modules from here that import React context,
// hooks, or component implementations.

export { getFormatLocales } from './hooks/utils/getFormatLocales';
export {
  getTranslationsSnapshot,
  preloadTranslations,
} from './functions/helpers/getTranslationsSnapshot';
export { t } from './functions/translation/t';
export { m } from './functions/translation/m';
export {
  getGT,
  getLiveMessages,
  getMessages,
} from './functions/translation/getters';
export { createRenderPipeline } from './utils/rendering/createRenderPipeline';
export type { RenderPipeline } from './utils/rendering/createRenderPipeline';
export type { RenderPreparedT } from './utils/translation/prepareT.shared';
export {
  getReactI18nCache,
  setReactI18nCache,
} from './i18n-cache/singleton-operations';
export { getDefaultRenderSettings } from './utils/rendering/getDefaultRenderSettings';

export type {
  RelativeTimeFormatOptions,
  RenderMethod,
  RenderVariable,
} from './utils/types';
export type { GTMarker } from './utils/marker';

export {
  internalInitializeGTSRA,
  type ReactInitializeGTParams,
} from './setup/initializeGTSRA';
export {
  initializeGTForTesting,
  type InitializeGTForTestingParams,
} from './setup/initializeGTForTesting';
export { initializeBrowserI18n } from './setup/initializeBrowserI18n';
export { initializeReactI18nCache } from './i18n-cache/initializeReactI18nCache';

export {
  ReactI18nCache,
  type ReactI18nCacheParams,
} from './i18n-cache/ReactI18nCache';
export { setI18nStore } from './i18n-store/singleton-operations';
export {
  getGlobalTranslationsSnapshot,
  setTranslationsSnapshotLoader,
  updateGlobalTranslationsSnapshot,
  type TranslationsSnapshot,
} from './translations-snapshot/singleton-operations';
export {
  ensureGlobalTranslationsSnapshot,
  loadGlobalTranslationsSnapshot,
} from './translations-snapshot/loadGlobalTranslationsSnapshot';
export { lookupGlobalSnapshotTranslation } from './translations-snapshot/lookupGlobalSnapshotTranslation';
export { I18nStore } from './i18n-store/I18nStore';
export { lookupTranslation } from './i18n-store/utils/translations';
export { getI18nConfig, initializeI18nConfig } from './setup/i18nConfig';
export {
  getConditionStore,
  setConditionStore,
  isConditionStoreInitialized,
} from './condition-store/singleton-operations';
export type { ReactI18nConfigParams as I18nConfigParams } from './setup/i18nConfig';
