import type { GTOptions } from 'gt-i18n';
import { createTx, type TX } from 'gt-i18n/internal';
import { getLocale } from './browser.js';
import { resolveLocale } from './config.js';

export type TxOptions = GTOptions & {
  /** Pass the request locale on the server, which has no global active locale. */
  locale?: string;
};

const current = /* @__PURE__ */ createTx(() => ({ locale: getLocale() }));

/** Translates at runtime and waits for the result, e.g. await tx({ locale })`Saved`. */
export const tx = ((
  first: TemplateStringsArray | TxOptions,
  ...holes: never[]
) => {
  if ('raw' in first) return current(first, ...holes);
  const { locale, ...options } = first;
  if (locale === undefined) return current(options);
  return createTx(() => ({ locale: resolveLocale(locale) }))(options);
}) as TX & ((options: TxOptions) => ReturnType<TX>);
