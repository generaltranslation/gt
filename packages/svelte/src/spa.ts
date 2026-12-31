import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import type { GT, M } from 'gt-i18n';
import {
  createGT,
  createMessages,
  getI18nConfig,
  type LocaleCandidates,
} from 'gt-i18n/internal';
import {
  detectLocale,
  readLocaleCookie,
  setBrowserState,
  spa,
} from './runtime/browser.js';
import {
  initializeGT,
  resolveLocale,
  type GTSvelteConfig,
} from './runtime/config.js';
import { GTState } from './runtime/state.svelte.js';
import { messageParams } from './runtime/strings.js';
import { warnLocaleLoadFailed } from './runtime/warnings.js';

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
  const runtime = getI18nConfig();
  const cookie = readLocaleCookie();
  const next = detectLocale(config.locale, cookie);
  const state = new GTState(resolveLocale());
  try {
    await state.setLocale(next);
  } catch (error) {
    if (runtime !== getI18nConfig()) return;
    warnLocaleLoadFailed(next, error);
  }
  if (runtime !== getI18nConfig()) return;
  setBrowserState(state);
  state.mount(next, cookie === readLocaleCookie());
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
