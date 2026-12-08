// The main entry loads react-native, which only Metro and a device can run.
// This one loads none of it, so tests in Node can map `gt-react-native` to it.
// Each name here takes whatever the real one takes and reads only what it uses.
import {
  getReadonlyConditionStore,
  getCurrentMessagesForTesting as getCurrentMessages,
  initializeGTForTesting as initializeGT,
  onCurrentMessagesChange,
} from '@generaltranslation/react-core/pure';
import { createElement, Fragment } from 'react';
import type { GTProviderProps } from './provider/GTProvider';
import type { GTSegmentProps } from '@generaltranslation/react-core/components';
import type { GetLocaleParams } from './utils/getLocale';

initializeGT();

// ===== Components ===== //
export {
  Select,
  Currency,
  DateTime,
  Derive,
  N,
  Num,
  Ordinal,
  Plural,
  RelativeTime,
  T,
  Var,
} from '@generaltranslation/react-core/components';

/** Renders its children: nothing below it needs a provider here. */
export function GTProvider({ children }: GTProviderProps) {
  return createElement(Fragment, null, children);
}

/** Renders its children, like GTProvider here. */
export function GTSegment({ children }: GTSegmentProps) {
  return createElement(Fragment, null, children);
}

// ===== Hooks ===== //
export {
  useCustomMapping,
  useDefaultLocale,
  useEnableI18n,
  useFormatLocales,
  useGT,
  useLocale,
  useLocaleDirection,
  useLocaleProperties,
  useLocales,
  useMessages,
  useRegion,
  useSetEnableI18n,
  useSetLocale,
  useSetRegion,
} from '@generaltranslation/react-core/hooks';
export { useLocaleSelector, useRegionSelector } from './hooks/selectors';

// ===== Functions ===== //
export {
  getTranslationsSnapshot,
  getGT,
  getMessages,
} from '@generaltranslation/react-core/pure';
export {
  msg,
  isMsg,
  mFallback,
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

/** There is no native store here, so nothing was saved. */
export function getLocaleFromNativeStore(_key?: string): string | null {
  return null;
}

/** The locale `initializeGT()` renders: there is no device to ask. */
export function getLocale(_params?: GetLocaleParams): string {
  return getReadonlyConditionStore().getLocale();
}

/** There is no device to ask. */
export function getNativeLocales(): string[] {
  return [];
}

export { getCurrentMessages, initializeGT, onCurrentMessagesChange };

// ===== Types ===== //
export type { GT, GTOptions, M, Msg, Part, Placeholder } from 'gt-i18n';
export type {
  CurrencyProps,
  DateTimeProps,
  NProps,
  NumProps,
  PluralProps,
  RelativeTimeProps,
  SelectProps,
} from '@generaltranslation/react-core/components-rsc';
export type { GTProviderProps, GTSegmentProps };
export type { GetLocaleParams };
export type { InitializeGTForTestingParams as InitializeGTParams } from '@generaltranslation/react-core/pure';
