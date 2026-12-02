export {
  // ===== Components ===== //
  Select,
  Ordinal,
  Plural,
  Derive,
  T,
  Currency,
  DateTime,
  RelativeTime,
  Var,
  N,
  Num,
  // Imported by the compiler's auto JSX injection
  GtInternalTranslateJsx,
  GtInternalVar,
} from '@generaltranslation/react-core/components';
export { LocaleSelector, useLocaleSelector } from 'gt-react';
export {
  // ===== Hooks ===== //
  useLocale,
  useSetLocale,
  useCustomMapping,
  useDefaultLocale,
  useEnableI18n,
  useSetEnableI18n,
  useLocales,
  useFormatLocales,
  useGT,
  useMessages,
} from '@generaltranslation/react-core/hooks';
// ===== Functions ===== //
export {
  msg,
  isMsg,
  mFallback,
  derive,
  plural,
  ordinal,
  select,
  num,
  date,
  time,
  part,
  n,
  t,
  m,
  onLocaleChange,
  type GT,
  type GTOptions,
  type M,
  type Msg,
  type Part,
  type Placeholder,
} from 'gt-i18n';
