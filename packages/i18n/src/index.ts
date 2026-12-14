export { initializeGT, type InitializeGTParams } from './setup/initializeGT';
export { setLocale } from './setup/setLocale';
export { onLocaleChange } from './setup/localeChanges';
export type { GT, GTOptions } from './translation-functions/gt';
export { t } from './translation-functions/cachedGT';
export {
  date,
  derive,
  n,
  num,
  part,
  plural,
  select,
  ordinal,
  time,
  type Part,
  type Placeholder,
} from './translation-functions/placeholders';
export { isMsg, msg, type Msg } from './translation-functions/msg';
export { mSource, type M } from './translation-functions/messages';
export { m } from './translation-functions/cachedMessages';
export {
  getLocale,
  getLocales,
  getDefaultLocale,
  getLocaleProperties,
  resolveCanonicalLocale,
} from './helpers/locale';
export { getVersionId } from './helpers/versionId';
