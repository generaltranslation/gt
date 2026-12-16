'use client';

import { initializeGT } from './setup/initGT';
/**
 * No initializeGTServer() here because we do not want to
 * initialize the AsyncConditionStore on the server side.
 *
 * No initializeGTClient() here because we do want to enforce
 * expiry times here.
 */
initializeGT();

// ===== Pages Router ===== //
export { parseLocale } from './pages-dir/parseLocale';
export { withGTServerSideProps } from './pages-dir/withGTServerSideProps';
export type { WithGTServerSideProps } from './pages-dir/withGTServerSideProps';
export { withGTStaticProps } from './pages-dir/withGTStaticProps';
export type { WithGTStaticProps } from './pages-dir/withGTStaticProps';

// ===== Components ===== //
export { ClientGTSegment as GTSegment } from './provider/ClientGTSegment';
export {
  Select,
  Currency,
  DateTime,
  Derive,
  GTProvider,
  GtInternalTranslateJsx,
  GtInternalVar,
  T,
  LocaleSelector,
  N,
  Num,
  Ordinal,
  Plural,
  RelativeTime,
  Var,
} from 'gt-react';

// ===== Hooks ===== //
export {
  useDefaultLocale,
  useGT,
  useLocaleDirection,
  useLocales,
  useLocaleProperties,
  useLocaleSelector,
  useLocale,
  useMessages,
  useSetLocale,
} from 'gt-react';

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
export { getTranslationsSnapshot } from '@generaltranslation/react-core/pure';
export { useLocalizeHref } from './link/useLocalizeHref';
export { isLocaleSupported } from './request/localeValidation';

// ===== Types ===== //
export type { GT, GTOptions, M, Msg, Part, Placeholder } from 'gt-i18n';

export { useGTImport } from './provider/GTLazyTranslations';
export { ServerLazyTranslations as GTLazyTranslations } from './provider/ServerLazyTranslations';
