import { initializeGTForTesting as initializeGT } from '@generaltranslation/react-core/pure';
import { followConditionStore } from 'gt-i18n/internal';
import { createElement, Fragment } from 'react';
import { createOrUpdateBrowserConditionStore as createOrUpdateStore } from './condition-store/createBrowserConditionStore';
import type { GTProviderProps } from './provider/GTProviderProps';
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

export { initializeGT };

/** Like `initializeGT()` here without a catalog: it loads nothing. */
export async function initializeGTSPA({
  defaultLocale,
  customMapping,
  timeZone,
}: InitializeGTSPAParams = {}): Promise<void> {
  initializeGT({ defaultLocale, customMapping, timeZone });
}

/** Like the real one, and t and m follow the store it creates: nothing else says so here. */
export const createOrUpdateBrowserConditionStore: typeof createOrUpdateStore = (
  config
) => {
  const conditionStore = createOrUpdateStore(config);
  followConditionStore();
  return conditionStore;
};

/** Renders its children: nothing below it needs a provider here. */
export function GTProvider({ children }: GTProviderProps) {
  return createElement(Fragment, null, children);
}
