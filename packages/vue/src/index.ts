export { Select, Ordinal, Plural } from './components/branches';
export { T } from './components/T';
export {
  Currency,
  DateTime,
  N,
  Num,
  RelativeTime,
  Var,
} from './components/variables';
export {
  getLocale,
  setLocale,
  getLocaleProperties,
  useLocale,
  useSetLocale,
  useDefaultLocale,
  useLocales,
  useCustomMapping,
  useFormatLocales,
  useLocaleDirection,
  useLocaleProperties,
} from './composables/locale';
export { getGT, getMessages, useGT, useMessages } from './composables/strings';
export {
  initializeGT,
  getTranslationsSnapshot,
  parseLocale,
} from './runtime/config';
export { createGT } from './runtime/state';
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
  getLocales,
  resolveCanonicalLocale,
  getVersionId,
  onLocaleChange,
} from 'gt-i18n';
export type { GT, GTOptions, M, Msg, Part, Placeholder } from 'gt-i18n';
export type {
  CreateGTOptions,
  GTPlugin,
  InitializeGTOptions,
  LoadTranslations,
  TranslationCatalog,
  TranslationsSnapshot,
} from './types';
