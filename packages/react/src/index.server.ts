'use client';

import type { ReactNode } from 'react';
import type { TxProps } from './utils/TxProps';

// SSR/context-capable React runtime surface. This entrypoint may import hooks,
// providers, and context modules, so it must be consumed as a client boundary by
// React Server Component frameworks.

export { initializeGTSRA as initializeGT } from './setup/initializeGTSRA';
export { parseLocale } from './functions/parseLocale';
export { useLocaleSelector } from './components/useLocaleSelector';

// ===== Components ===== //
export { GTProvider } from './provider/GTProvider.server';
export { ServerGTProvider as GtInternalSnapshotProvider } from './provider/ServerGTProvider';
export { LocaleSelector } from './components/LocaleSelector';

// ===== Components ===== //
export {
  Select,
  Ordinal,
  Plural,
  Derive,
  GtInternalTranslateJsx,
  GtInternalVar,
  T,
  Currency,
  DateTime,
  RelativeTime,
  Var,
  N,
  Num,
  GTSegment,
} from '@generaltranslation/react-core/components';

export async function Tx(_props: TxProps): Promise<ReactNode> {
  throw new Error('Tx is only supported via RSC');
}

// ===== Hooks ===== //
export {
  useLocale,
  useCustomMapping,
  useDefaultLocale,
  useLocales,
  useFormatLocales,
  useGT,
  useMessages,
  useLocaleDirection,
  useLocaleProperties,
  useSetLocale,
} from '@generaltranslation/react-core/hooks';

// ===== Functions ===== //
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
export {
  getTranslationsSnapshot,
  getGT,
  getMessages,
} from '@generaltranslation/react-core/pure';

// ===== Types ===== //
export type {
  SelectProps,
  CurrencyProps,
  DateTimeProps,
  JsxTranslationOptions,
  NProps,
  NumProps,
  PluralProps,
  PreparedT,
  RelativeTimeProps,
  ResolvedCurrencyProps,
  ResolvedDateTimeProps,
  ResolvedNProps,
  ResolvedNumProps,
  ResolvedPluralProps,
  ResolvedRelativeTimeProps,
} from '@generaltranslation/react-core/components-rsc';
export type {
  RelativeTimeFormatOptions,
  RenderVariable,
} from '@generaltranslation/react-core/pure';

export type {
  GTProviderProps,
  SharedGTProviderProps,
} from './provider/GTProviderProps';
export type { GTSegmentProps } from '@generaltranslation/react-core/components';
export { GtInternalRuntimeTranslateJsx } from 'gt-i18n/internal';
export type { GT, GTOptions, M, Msg, Part, Placeholder } from 'gt-i18n';
