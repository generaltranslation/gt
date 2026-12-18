import type { Content } from '@generaltranslation/format';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import { getI18nCache, isDevHotReloadEnabled } from 'gt-i18n/internal';
import type { LookupOptions } from 'gt-i18n/internal';
import type { GTState } from './state.svelte.js';

let lastError: string | undefined;

/**
 * In development, with credentials, requests a translation the cache missed
 * and re-runs `state`'s lookups when it arrives. The cache shares one request
 * per translation while it is in flight.
 */
export function requestMissingTranslation(
  state: GTState,
  locale: string,
  content: Content,
  options: LookupOptions
): void {
  if (!isDevHotReloadEnabled()) return;
  getI18nCache()
    .lookupTranslationWithFallback(locale, content, options)
    .then(() => {
      // A cache that expires at once loses the translation, and re-running
      // the lookup would request it again, forever.
      if (state.lookupTranslation(locale, content, options) != null) {
        state.invalidate();
      }
    })
    .catch(logRuntimeTranslationError);
}

function logRuntimeTranslationError(error: unknown): void {
  const details = formatDiagnosticErrorDetails(error);
  if (details && lastError === details) return;
  lastError = details;
  console.warn(
    createDiagnosticMessage({
      source: 'gt-svelte',
      severity: 'Warning',
      whatHappened: 'A development runtime translation request failed',
      wayOut: 'The source content stays on screen',
      details,
    })
  );
}
