import {
  createGT,
  initializeTestCatalog,
  lookupCachedTranslation,
} from 'gt-i18n/internal';
import { resolveLocale, localeCookie } from './runtime/config.js';
import { setBrowserState } from './runtime/browser.js';
import { GTState } from './runtime/state.svelte.js';
import type { tx as runtimeTx, TxOptions } from './runtime/tx.js';
import { t, type InitializeGTSPAParams } from './spa.js';

export * from './index.js';
export * from './spa.js';
export { default as GTProvider } from './components/TestProvider.svelte';

class TestState extends GTState {
  override async setLocale(): Promise<void> {}
}

/** Render a fixed locale with an optional catalog, without a loader or provider. */
export function initializeGT(
  config: Parameters<typeof initializeTestCatalog>[0] &
    Pick<InitializeGTSPAParams, 'localeCookieName'>
): void {
  const { locale, translations } = initializeTestCatalog(config);
  localeCookie.configure(config);
  const state = new TestState(locale);
  state.hydrate(locale, translations[locale] ?? {});
  setBrowserState(state);
}

export async function initializeGTSPA(
  config: InitializeGTSPAParams
): Promise<void> {
  initializeGT(config);
}

/** A missing translation in a test renders source instead of contacting the runtime service. */
export const tx = ((
  first: TemplateStringsArray | TxOptions,
  ...holes: never[]
) => {
  if ('raw' in first) return Promise.resolve(t(first, ...holes));
  const { locale, ...options } = first;
  const tag =
    locale === undefined
      ? t
      : createGT({
          getLocale: () => resolveLocale(locale),
          lookupTranslation: lookupCachedTranslation,
        });
  return async (strings: TemplateStringsArray, ...values: never[]) =>
    tag(options)(strings, ...values);
}) as typeof runtimeTx;
