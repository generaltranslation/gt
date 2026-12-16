import { initializeGTForTesting as initializeGT } from '@generaltranslation/react-core/pure';
import { createElement, Fragment, type ReactElement } from 'react';
import type { GTProviderProps } from './provider/GTProviderProps';
import type { GTSegmentProps } from '@generaltranslation/react-core/components';
import type { InitializeGTSPAParams } from './setup/initializeGTSPA';

// The names below replace the ones this re-exports: local exports come first.
// Each takes whatever the real one takes and reads only what it uses.
export * from './index.client';
// This entry stands in for gt-react/spa too, so a test runner maps both names to it.
export { t, m } from '@generaltranslation/react-core/pure';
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

export { initializeGT };

/** Like `initializeGT()` here without a catalog: it loads nothing. */
export async function initializeGTSPA(
  config: InitializeGTSPAParams
): Promise<void> {
  const { defaultLocale, customMapping, timeZone } =
    // oxlint-disable-next-line typescript/no-unnecessary-condition -- Left out from JavaScript, the config gets the error of one with no default locale.
    config ?? ({} as InitializeGTSPAParams);
  initializeGT({ defaultLocale, customMapping, timeZone });
}

/** Renders its children: nothing below it needs a provider here. */
export function GTProvider({ children }: GTProviderProps): ReactElement {
  return createElement(Fragment, null, children);
}

export { GTProvider as GtInternalSnapshotProvider };

/** Renders its children, like GTProvider here. */
export function GTSegment({ children }: GTSegmentProps): ReactElement {
  return createElement(Fragment, null, children);
}
