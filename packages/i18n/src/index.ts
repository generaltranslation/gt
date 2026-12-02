export { initializeGT, type InitializeGTParams } from './setup/initializeGT';
export { setLocale } from './setup/setLocale';
export { onLocaleChange } from './condition-store/currentConditions';
export { t, type GT, type GTOptions } from './translation-functions/gt';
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
export { m, mFallback, type M } from './translation-functions/messages';
export {
  getLocale,
  getRegion,
  getLocales,
  getDefaultLocale,
  getLocaleProperties,
  resolveCanonicalLocale,
} from './helpers/locale';
export { getVersionId } from './helpers/versionId';
