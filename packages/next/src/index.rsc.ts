import 'server-only';

import { initializeGTServer } from './setup/initGT.server';
initializeGTServer();

// ===== Components ===== //
export { Currency } from './variables/Currency';
export { DateTime } from './variables/DateTime';
export { GTCookies } from './provider/GTCookies';
export { GTProvider } from './provider/GTProvider';
export { GTSegment } from './provider/GTSegment';
export { N } from './variables/N';
export { Num } from './variables/Num';
export { Ordinal } from './branches/Ordinal';
export { Plural } from './branches/Plural';
export { RelativeTime } from './variables/RelativeTime';
export { GtInternalTranslateJsx, T } from './server-dir/buildtime/T';
export { GtInternalVar, Var } from './variables/Var';

// ===== Hooks ===== //
export { useLocale } from './request/getLocale';
export { useLocaleDirection } from './request/getLocaleDirection';
export { useLocalizeHref } from './link/getLocalizeHref';
export { useMessages, useGT } from './server-dir/buildtime/getGT';

// ===== Client Boundary ===== //

export { Client_LocaleSelector as LocaleSelector } from './utils/client-boundary';

// ===== other ===== //

// ===== gt-react Components ===== //
export { Select, Derive } from 'gt-react';

// ===== gt-react Hooks ===== //
export { useDefaultLocale, useLocaleProperties, useLocales } from 'gt-react';

// ===== Functions ===== //
export {
  date,
  derive,
  getDefaultLocale,
  getLocaleProperties,
  getLocales,
  resolveCanonicalLocale,
  getVersionId,
  isMsg,
  mSource,
  msg,
  n,
  num,
  part,
  plural,
  select,
  ordinal,
  time,
} from 'gt-i18n';
export { isLocaleSupported } from './request/localeValidation';

// ===== Types ===== //
export type { GTSegmentProps } from './utils/types';
export type { GT, GTOptions, M, Msg, Part, Placeholder } from 'gt-i18n';
export type { WithGTServerSideProps } from './pages-dir/withGTServerSideProps';
export type { WithGTStaticProps } from './pages-dir/withGTStaticProps';
