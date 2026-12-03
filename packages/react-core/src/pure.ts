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
  getCurrentMessages,
  getGT,
  getMessages,
} from './functions/translation/getters';
export {
  onCurrentMessagesChange,
  readPublishedConditions,
} from './condition-store/publishedConditions';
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
  getCurrentMessagesForTesting,
  initializeGTForTesting,
  type InitializeGTForTestingParams,
} from './setup/initializeGTForTesting';

export {
  ReactI18nCache,
  type ReactI18nCacheParams,
} from './i18n-cache/ReactI18nCache';
export { setI18nStore } from './i18n-store/singleton-operations';
export { I18nStore, sourceOnlyI18nStore } from './i18n-store/I18nStore';
export { getI18nConfig, initializeI18nConfig } from './setup/i18nConfig';
export { getReadonlyConditionStore } from './condition-store/singleton-operations';
export { getLiveSwitch, type LiveSwitchRuntime } from './utils/liveSwitch';
export type { ReactI18nConfigParams as I18nConfigParams } from './setup/i18nConfig';
