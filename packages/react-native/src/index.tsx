// ===== Components ===== //
export {
  Branch,
  Currency,
  DateTime,
  Derive,
  Num,
  Plural,
  RelativeTime,
  T,
  Var,
  GTSegment,
} from '@generaltranslation/react-core/components';
export type { GTSegmentProps } from '@generaltranslation/react-core/components';
export { GTProvider } from './provider/GTProvider';

// ===== Hooks ===== //
export {
  useCustomMapping,
  useDefaultLocale,
  useEnableI18n,
  useFormatLocales,
  useGT,
  useLocale,
  useLocaleDirection,
  useLocaleProperties,
  useLocales,
  useMessages,
  useRegion,
  useSetEnableI18n,
  useSetLocale,
  useSetRegion,
  useTranslations,
} from '@generaltranslation/react-core/hooks';
export { useLocaleSelector, useRegionSelector } from './hooks/selectors';

// ===== Functions ===== //
export {
  createRenderPipeline,
  decodeMsg,
  decodeOptions,
  decodeVars,
  declareVar,
  derive,
  getDefaultLocale,
  getFormatLocales,
  getLocaleProperties,
  getLocales,
  resolveCanonicalLocale,
  getReactI18nCache,
  getTranslationsSnapshot,
  getVersionId,
  gtFallback,
  mFallback,
  msg,
  setReactI18nCache,
} from '@generaltranslation/react-core/pure';
export { getLocaleFromNativeStore } from './utils/nativeStore';
export { getLocale } from './utils/getLocale';
export { initializeGT } from './setup/initializeGT';

// ===== Types ===== //
export type {
  GTTranslationOptions,
  RuntimeTranslationOptions,
  RenderPipeline,
  RenderPreparedT,
} from '@generaltranslation/react-core/pure';
export type { GTProviderProps } from './provider/GTProvider';
export type { GetLocaleParams } from './utils/getLocale';
export type { InitializeGTParams } from './setup/initializeGT';
