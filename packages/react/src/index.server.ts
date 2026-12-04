'use client';

import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import type { ReactNode } from 'react';
import type { TxProps } from './utils/TxProps';

// SSR/context-capable React runtime surface. This entrypoint may import hooks,
// providers, and context modules, so it must be consumed as a client boundary by
// React Server Component frameworks.

export { initializeGTSRA as initializeGT } from './setup/initializeGTSRA';
export { parseLocale } from './functions/parseLocale';
export { useLocaleSelector } from './components/useLocaleSelector';
export { useRegionSelector } from './components/useRegionSelector';

type InitializeGTSPA = typeof import('./setup/initializeGTSPA').initializeGTSPA;
type CreateOrUpdateBrowserConditionStore =
  typeof import('./condition-store/createBrowserConditionStore').createOrUpdateBrowserConditionStore;

const createBrowserConditionStoreServerError = createDiagnosticMessage({
  source: 'gt-react',
  severity: 'Error',
  whatHappened:
    'createOrUpdateBrowserConditionStore() cannot be called from the server runtime entry point',
  why: 'createOrUpdateBrowserConditionStore() initializes browser-only condition state.',
  fix: 'Call createOrUpdateBrowserConditionStore() from the browser runtime entry point.',
});

export const initializeGTSPA: InitializeGTSPA = async () => {
  throw new Error(
    createDiagnosticMessage({
      source: 'gt-react',
      severity: 'Error',
      whatHappened:
        'initializeGTSPA() cannot be called from the server runtime entry point',
      why: 'initializeGTSPA() initializes browser-only SPA state and translation cache behavior.',
      fix: 'Use initializeGT() for server-rendered React runtimes or import initializeGTSPA from the browser entry point.',
    })
  );
};

export const createOrUpdateBrowserConditionStore: CreateOrUpdateBrowserConditionStore =
  () => {
    throw new Error(createBrowserConditionStoreServerError);
  };

// ===== Components ===== //
export { GTProvider } from './provider/GTProvider.server';
export { LocaleSelector } from './components/LocaleSelector';
export { RegionSelector } from './components/RegionSelector';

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
} from '@generaltranslation/react-core/components';

export async function Tx(_props: TxProps): Promise<ReactNode> {
  throw new Error('Tx is only supported via RSC');
}

// ===== Hooks ===== //
export {
  useLocale,
  useRegion,
  useCustomMapping,
  useDefaultLocale,
  useEnableI18n,
  useLocales,
  useFormatLocales,
  useGT,
  useMessages,
  useLocaleDirection,
  useLocaleProperties,
  useSetLocale,
  useSetRegion,
  useSetEnableI18n,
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
export { GtInternalRuntimeTranslateJsx } from 'gt-i18n/internal';
export type { GT, GTOptions, M, Msg, Part, Placeholder } from 'gt-i18n';
