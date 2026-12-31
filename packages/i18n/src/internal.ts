export {
  createGT,
  lookupSource,
  type CreateGTParams,
} from './translation-functions/gt';
export {
  getGT,
  loadCreateGTParams,
  lookupCachedTranslation,
  renderCachedMessage,
} from './translation-functions/cachedGT';
export { createMessages } from './translation-functions/messages';
export { getMessages } from './translation-functions/cachedMessages';
export {
  isPrecomputedMessage,
  type PrecomputedMessage,
} from './translation-functions/renderMessage';
export { createTx, type TX } from './translation-functions/tx';
export {
  dyn,
  resolveDerivableText,
  type DerivableText,
} from './translation-functions/placeholders';
export { GtInternalRuntimeTranslateJsx } from './translation-functions/internal/runtime-translate';
export { createLookupOptions } from './translation-functions/internal/helpers';
export { I18nCache } from './i18n-cache/I18nCache';
export { getTranslationRuntimeParams } from './i18n-config/createGTRuntime';
export { getLoadTranslationsType } from './i18n-cache/utils/getLoadTranslationsType';
export { dedupePending } from './i18n-cache/translations-manager/utils/dedupePending';
export { routeCreateTranslationLoader } from './i18n-cache/translations-manager/translations-loaders/routeCreateTranslationLoader';
export { ConditionStore } from './condition-store/ConditionStore';
export { copyJson } from './utils/copyJson';
export {
  markStartedInSource,
  tellListeners,
  tellOfLoadedLocale,
} from './setup/localeChanges';
export type { ConditionStoreParams } from './condition-store/ConditionStore';
export type {
  ConfiguredLocale,
  LocaleCandidates,
} from './i18n-config/I18nConfig';
export { getI18nCache, setI18nCache } from './i18n-cache/singleton-operations';
export { getTranslateListenerKey } from './utils/listenerKeys';
export type { TranslateListenerLookup } from './utils/listenerKeys';

export {
  getI18nConfig,
  initializeI18nConfig,
  isI18nConfigInitialized,
  setI18nConfig,
} from './i18n-config/singleton-operations';
export { I18nConfig } from './i18n-config/I18nConfig';
export { isDevHotReloadEnabled } from './i18n-config/isDevHotReloadEnabled';
export type { I18nConfigParams } from './i18n-config/I18nConfig';
export { createConditionStoreSingleton } from './condition-store/createConditionStoreSingleton';
export { createGlobalSingleton } from './globals/createGlobalSingleton';
export { initializeTestCatalog } from './setup/initializeTestCatalog';
export { getRuntimeEnvironment } from './utils/getRuntimeEnvironment';
export { hashContent } from './utils/hashContent';

export type {
  I18nCacheConstructorParams,
  I18nCacheConfig,
  ConditionStoreInterface,
  ScopedConditionStoreInterface,
  AsyncReadonlyConditionStoreInterface,
} from './i18n-cache/types';
export type { TranslationsLoader } from './i18n-cache/translations-manager/translations-loaders/types';
export type {
  JsxLookupOptions,
  LookupOptions,
  NormalizedLookupOptions,
  TranslationMetadata,
  TranslationOptions,
  TranslationVariables,
} from './translation-functions/types/options';
export type {
  Hash,
  LocaleKey,
} from './i18n-cache/translations-manager/TranslationsCache';
