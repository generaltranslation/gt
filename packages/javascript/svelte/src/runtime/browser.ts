import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import {
  getI18nConfig,
  tellListeners,
  type LocaleCandidates,
} from 'gt-i18n/internal';
import {
  getBrowserCookieValue,
  setBrowserCookieValue,
} from '@generaltranslation/web/client';
import { localeCookie } from './config.js';
import type { GTState } from './state.svelte.js';

const roots: GTState[] = [];
export let spa: GTState | undefined;

export function activeRoot() {
  return roots.at(-1) ?? spa;
}

export function setBrowserState(state: GTState | undefined): void {
  roots.length = 0;
  spa = state;
}

export function readLocaleCookie() {
  return getBrowserCookieValue(localeCookie.getName());
}

export function detectLocale(
  locale: LocaleCandidates,
  cookie: string | undefined
): string {
  const config = getI18nConfig();
  return config.resolveSupportedLocale([
    ...(Array.isArray(locale) ? locale : locale ? [locale] : []),
    ...(cookie ? [cookie] : []),
    ...navigator.languages,
  ]);
}

export function registerRoot(state: GTState): () => void {
  roots.push(state);
  return () => {
    const index = roots.indexOf(state);
    if (index === -1) return;
    roots.splice(index, 1);
    state.release(roots.slice(index));
    if (index === roots.length) activeRoot()?.restore();
  };
}

export function syncBrowser(
  state: GTState,
  status: 'fallback' | 'ready' | 'changed',
  persist = true
): void {
  if (activeRoot() !== state || !state.mounted) return;
  const locale = state.locale;
  const config = getI18nConfig();
  document.documentElement.lang = config.resolveCanonicalLocale(locale);
  document.documentElement.dir = config.getLocaleDirection(locale);
  if (status === 'fallback') return;
  if (persist) setBrowserCookieValue(localeCookie.getName(), locale);
  if (status !== 'changed') return;
  tellListeners(locale);
  // Module-level SPA messages cannot be recomputed by a reactive render.
  if (state === spa) globalThis.location.reload();
}

/** The active browser locale, or the configured default outside the browser. */
export function getLocale(): string {
  return activeRoot()?.locale ?? getI18nConfig().getDefaultLocale();
}

/**
 * Returns the properties of a locale.
 * @param locale - Locale to inspect, or the active browser locale if omitted.
 */
export function getLocaleProperties(locale = getLocale()) {
  return getI18nConfig().getLocaleProperties(locale);
}

/**
 * Changes the root browser locale after its translations load. An SPA reloads the page.
 * @param locale - Requested locale or locales in order of preference.
 */
export async function setLocale(
  locale: NonNullable<LocaleCandidates>
): Promise<void> {
  const root = activeRoot();
  if (!root) {
    throw new Error(
      createDiagnosticMessage({
        source: 'gt-svelte',
        severity: 'Error',
        whatHappened: 'Cannot change the locale without a browser runtime',
        fix: 'Mount <GTProvider> or await initializeGTSPA() first',
      })
    );
  }
  await root.setLocale(locale);
}
