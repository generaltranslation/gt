import {
  getCurrentMessagesForTesting as getCurrentMessages,
  initializeGTForTesting as initializeGT,
} from '@generaltranslation/react-core/pure';
import { createElement, Fragment } from 'react';
import type { GTProviderProps } from './provider/GTProviderProps';
import type { GTSegmentProps } from '@generaltranslation/react-core/components';
import type { InitializeGTSPAParams } from './setup/initializeGTSPA';

initializeGT();

// The names below replace the ones this re-exports: local exports come first.
// Each takes whatever the real one takes and reads only what it uses.
export * from './index.client';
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

export { getCurrentMessages, initializeGT };

/** Like `initializeGT()` here without a catalog: it loads nothing. */
export async function initializeGTSPA({
  defaultLocale,
  customMapping,
  timeZone,
}: InitializeGTSPAParams = {}): Promise<void> {
  initializeGT({ defaultLocale, customMapping, timeZone });
}

/** Renders its children: nothing below it needs a provider here. */
export function GTProvider({ children }: GTProviderProps) {
  return createElement(Fragment, null, children);
}

/** Renders its children, like GTProvider here. */
export function GTSegment({ children }: GTSegmentProps) {
  return createElement(Fragment, null, children);
}
