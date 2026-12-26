import {
  getI18nCache,
  getI18nConfig,
  I18nCache,
  initializeI18nConfig,
  setI18nCache,
} from 'gt-i18n/internal';
import {
  addRuntimeCredentials,
  createLocaleCookie,
  type LocaleCookieConfig,
} from '@generaltranslation/web';
import { getRequestLocaleCandidates } from '@generaltranslation/web/request';
import type {
  I18nCacheConstructorParams,
  I18nConfigParams,
} from 'gt-i18n/internal';
import type { Content } from '@generaltranslation/format';
import { getLocale, setBrowserState } from './browser.js';

/** Configuration for {@link initializeGT}. */
export type GTSvelteConfig = I18nConfigParams &
  I18nCacheConstructorParams &
  LocaleCookieConfig;

export const localeCookie = /* @__PURE__ */ createLocaleCookie('svelte');

/**
 * Resolve the request locale from the configured cookie, then Accept-Language.
 * @param request - An incoming Web Request or any object exposing a Fetch `Headers` instance.
 */
export function parseLocale(request: Pick<Request, 'headers'>): string {
  return getI18nConfig().resolveSupportedLocale(
    getRequestLocaleCandidates(request.headers, localeCookie.getName())
  );
}

/** Serializable translations for one locale, as returned by {@link loadTranslations}. */
export type GTTranslationsData = {
  /** Resolved supported locale code. */
  locale: string;
  /** Map of content hashes to translated catalog entries. */
  translations: Record<string, Content>;
};

/**
 * Initializes General Translation. Call it once, from a module shared by the
 * server and the browser, before rendering or loading translations.
 * Calling it again replaces the configuration and clears cached translations.
 * `projectId` and `apiKey` default to the `GT_PROJECT_ID` and `GT_API_KEY`
 * environment variables; `gtSvelte()` from `gt-svelte/vite` passes them to
 * the browser, and the API key only while the dev server runs.
 *
 * @param config - Locale, formatting, caching, and catalog loader settings.
 *
 * @example
 * ```ts
 * // src/lib/gt.ts
 * import { initializeGT } from 'gt-svelte';
 * import gtConfig from '../../gt.config.json';
 *
 * initializeGT({
 *   ...gtConfig,
 *   loadTranslations: (locale) =>
 *     import(`../_gt/${locale}.json`).then((module) => module.default),
 * });
 * ```
 */
export function initializeGT(config: GTSvelteConfig): void {
  const runtimeConfig = addRuntimeCredentials(config, 'gt-svelte');
  initializeI18nConfig(runtimeConfig);
  localeCookie.configure(runtimeConfig);
  setBrowserState(undefined);
  setI18nCache(
    new I18nCache<Content>({
      ...runtimeConfig,
      // In the browser, translations usually arrive once, from a load
      // function that client-side navigation does not rerun, so nothing
      // would reload them after they expire. Servers keep the default
      // expiry so long-running processes pick up new translations.
      cacheExpiryTime:
        config.cacheExpiryTime === undefined && typeof window !== 'undefined'
          ? null
          : config.cacheExpiryTime,
    })
  );
}

/**
 * Resolves a requested locale (or list of preferred locales) to a supported
 * locale, falling back to the default locale.
 *
 * @param candidates - Preferred locale code or ordered list of candidate locale codes.
 */
export function resolveLocale(candidates?: string | string[]): string {
  return getI18nConfig().resolveSupportedLocale(candidates);
}

/**
 * Returns the text direction of a locale, for the `dir` attribute. It does
 * not need a component, so it also works on the server, for example in
 * `hooks.server.ts`.
 *
 * @param locale - BCP 47 locale code or configured custom alias.
 *
 * @example
 * ```ts
 * getLocaleDirection('ar'); // 'rtl'
 * getLocaleDirection('fr'); // 'ltr'
 * ```
 */
export function getLocaleDirection(locale = getLocale()): 'ltr' | 'rtl' {
  return getI18nConfig().getLocaleDirection(locale);
}

/**
 * Loads the translations for a locale so they can be passed to
 * `<GTProvider>`. Run it in a `load` function so server rendering and
 * hydration both have the translations synchronously.
 *
 * @param locale - Preferred locale code or ordered list of candidate locale codes.
 *
 * @example
 * ```ts
 * // src/routes/+layout.ts
 * import '$lib/gt';
 * import { loadTranslations } from 'gt-svelte';
 *
 * export const load = async () => ({ gt: await loadTranslations('fr') });
 * ```
 */
export async function loadTranslations(
  locale?: string | string[]
): Promise<GTTranslationsData> {
  const resolvedLocale = resolveLocale(locale);
  const translations = await getI18nCache().loadTranslations(resolvedLocale);
  return { locale: resolvedLocale, translations };
}
