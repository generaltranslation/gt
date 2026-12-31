'use client';

import type {
  parseLocale as _parseLocale,
  withGTServerSideProps as _withGTServerSideProps,
  withGTStaticProps as _withGTStaticProps,
} from './index.types';
import { initializeGTClient } from './setup/initGT.client';
initializeGTClient();

// ===== Components ===== //
export { GTCookies } from './provider/GTCookies';
export { GTProvider } from './provider/PagesGTProvider';
export { ClientGTSegment as GTSegment } from './provider/ClientGTSegment';
export {
  Select,
  Currency,
  DateTime,
  Derive,
  GtInternalTranslateJsx,
  GtInternalVar,
  LocaleSelector,
  N,
  Num,
  Ordinal,
  Plural,
  RelativeTime,
  T,
  Var,
} from 'gt-react';

// ===== Hooks ===== //
export {
  useDefaultLocale,
  useGT,
  useLocale,
  useLocaleDirection,
  useLocaleProperties,
  useLocales,
  useLocaleSelector,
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
export type { GTSegmentProps } from './utils/types';
export type { GT, GTOptions, M, Msg, Part, Placeholder } from 'gt-i18n';
export type { WithGTServerSideProps } from './pages-dir/withGTServerSideProps';
export type { WithGTStaticProps } from './pages-dir/withGTStaticProps';

// Declared and not exported: a Pages Router page is type-checked for the browser too, where Next.js removes its server functions and their imports.
export declare const parseLocale: typeof _parseLocale;
export declare const withGTServerSideProps: typeof _withGTServerSideProps;
export declare const withGTStaticProps: typeof _withGTStaticProps;
