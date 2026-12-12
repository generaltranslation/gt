// ===== Components ===== //
export {
  Select,
  Currency,
  DateTime,
  Derive,
  N,
  Num,
  Ordinal,
  Plural,
  RelativeTime,
  T,
  Var,
  GTSegment,
} from '@generaltranslation/react-core/components';
export { GTProvider } from './provider/GTProvider';

// ===== Hooks ===== //
export {
  useCustomMapping,
  useDefaultLocale,
  useFormatLocales,
  useGT,
  useLocale,
  useLocaleDirection,
  useLocaleProperties,
  useLocales,
  useMessages,
  useSetLocale,
} from '@generaltranslation/react-core/hooks';
export { useLocaleSelector } from './hooks/selectors';

// ===== Functions ===== //
export {
  getTranslationsSnapshot,
  getGT,
  getLiveMessages,
  getMessages,
} from '@generaltranslation/react-core/pure';
export { setLocale, onLocaleChange } from 'gt-i18n';
export {
  msg,
  isMsg,
  mSource,
  derive,
  plural,
  ordinal,
  select,
  num,
  date,
  time,
  part,
  n,
  getDefaultLocale,
  getLocaleProperties,
  getLocales,
  resolveCanonicalLocale,
  getVersionId,
} from 'gt-i18n';
export { getLocaleFromNativeStore } from './utils/nativeStore';
export { getLocale } from './utils/getLocale';
export { getNativeLocales } from './utils/getNativeLocales';
export { initializeGT } from './setup/initializeGT';

// ===== Types ===== //
export type { GT, GTOptions, M, Msg, Part, Placeholder } from 'gt-i18n';
export type {
  CurrencyProps,
  DateTimeProps,
  NProps,
  NumProps,
  PluralProps,
  RelativeTimeProps,
  SelectProps,
} from '@generaltranslation/react-core/components-rsc';
export type { GTProviderProps } from './provider/GTProvider';
export type { GTSegmentProps } from '@generaltranslation/react-core/components';
export type { GetLocaleParams } from './utils/getLocale';
export type { ReactInitializeGTParams as InitializeGTParams } from '@generaltranslation/react-core/pure';
