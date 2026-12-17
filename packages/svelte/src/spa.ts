import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import type { GT, M } from 'gt-i18n';
import {
  createGT,
  createMessages,
  type LocaleCandidates,
} from 'gt-i18n/internal';
import { detectLocale, setBrowserState, spa } from './runtime/browser';
import {
  initializeGT,
  resolveLocale,
  type GTSvelteConfig,
} from './runtime/config.js';
import { GTState } from './runtime/state.svelte';
import { messageParams } from './runtime/strings';
import { warnLocaleLoadFailed } from './runtime/warnings';

export type InitializeGTSPAParams = GTSvelteConfig & {
  locale?: LocaleCandidates;
};

/**
 * Call once in the browser, before mounting the app. Changing locale reloads the page.
 * @param config - Runtime settings and optional starting locale, before the cookie and browser languages.
 */
export async function initializeGTSPA(
  config: InitializeGTSPAParams
): Promise<void> {
  if (typeof window === 'undefined') {
    throw new Error(
      createDiagnosticMessage({
        source: 'gt-svelte',
        severity: 'Error',
        whatHappened: 'initializeGTSPA() requires a browser',
        fix: 'For server rendering, use initializeGT() and <GTProvider>',
      })
    );
  }
  initializeGT(config);
  const next = detectLocale(config.locale);
  const state = new GTState(resolveLocale());
  try {
    await state.setLocale(next);
  } catch (error) {
    warnLocaleLoadFailed(next, error);
  }
  setBrowserState(state);
  state.mount(next);
}

const params = /* @__PURE__ */ messageParams(() => {
  if (!spa) {
    throw new Error(
      createDiagnosticMessage({
        source: 'gt-svelte',
        severity: 'Error',
        whatHappened: 'The SPA runtime is not initialized',
        fix: 'Await initializeGTSPA() before using t or m',
      })
    );
  }
  return spa;
});

export const t: GT = /* @__PURE__ */ createGT(params);
export const m: M = /* @__PURE__ */ createMessages(params);
