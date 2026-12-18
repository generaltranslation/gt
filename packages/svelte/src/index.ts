export { default as T } from './components/T.svelte';
export { default as GTProvider } from './components/GTProvider.svelte';
export { default as Var } from './components/Var.svelte';
export { default as Num } from './components/Num.svelte';
export { default as N } from './components/N.svelte';
export { default as Currency } from './components/Currency.svelte';
export { default as DateTime } from './components/DateTime.svelte';
export { default as RelativeTime } from './components/RelativeTime.svelte';
export { default as Select } from './components/Select.svelte';
export { default as Plural } from './components/Plural.svelte';
export { default as Ordinal } from './components/Ordinal.svelte';
export {
  getLocaleDirection,
  initializeGT,
  loadTranslations,
  parseLocale,
  resolveLocale,
} from './runtime/config.js';
export type { GTSvelteConfig, GTTranslationsData } from './runtime/config.js';
export { tx, type TxOptions } from './runtime/tx.js';
export {
  getLocale,
  getLocaleProperties,
  setLocale,
} from './runtime/browser.js';
export {
  getGT,
  getMessages,
  useCustomMapping,
  useFormatLocales,
  useDefaultLocale,
  useGT,
  useLocale,
  useLocaleDirection,
  useLocaleProperties,
  useLocales,
  useMessages,
  useSetLocale,
} from './runtime/strings.js';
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
export { dyn } from 'gt-i18n/internal';
export type { LocaleProperties } from '@generaltranslation/format';
export type { GT, GTOptions, M, Msg, Part, Placeholder } from 'gt-i18n';
