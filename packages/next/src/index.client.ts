'use client';

import { initializeGTClient } from './setup/initGT.client';
initializeGTClient();

import type {
  GetServerSideProps,
  GetServerSidePropsContext,
  PreviewData,
} from 'next';
import type { ParsedUrlQuery } from 'querystring';
import type { WithGTServerSideProps } from './pages-dir/withGTServerSideProps';
import type {
  WithGTStaticProps,
  WithGTStaticPropsFunction,
} from './pages-dir/withGTStaticProps';
import { createWithGTStaticPropsClientError } from './errors/client';

// ===== Unsupported Server APIs ===== //
export function parseLocale<
  Params extends ParsedUrlQuery = ParsedUrlQuery,
  Preview extends PreviewData = PreviewData,
>(_: GetServerSidePropsContext<Params, Preview>): string {
  throw new Error(
    'parseLocale() is only available from gt-next on the server.'
  );
}

export function withGTServerSideProps<
  Props extends Record<string, unknown> = Record<string, unknown>,
  Params extends ParsedUrlQuery = ParsedUrlQuery,
  Preview extends PreviewData = PreviewData,
>(
  _?: GetServerSideProps<Props, Params, Preview>
): GetServerSideProps<WithGTServerSideProps<Props>, Params, Preview> {
  throw new Error(
    'withGTServerSideProps() is only available from gt-next on the server.'
  );
}

export const withGTStaticProps: WithGTStaticPropsFunction = () => {
  throw new Error(createWithGTStaticPropsClientError());
};

// ===== Components ===== //
export {
  Select,
  Currency,
  DateTime,
  Derive,
  GTProvider,
  GTSegment,
  GtInternalTranslateJsx,
  GtInternalVar,
  LocaleSelector,
  N,
  Num,
  Ordinal,
  Plural,
  RegionSelector,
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
  useRegion,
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
  mFallback,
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
export type { GTSegmentProps } from 'gt-react';
export type { WithGTServerSideProps, WithGTStaticProps };
