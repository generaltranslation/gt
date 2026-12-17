import type { GT, M } from 'gt-i18n';
import {
  createGT,
  createMessages,
  getGT as loadGT,
  getMessages as loadMessages,
  getI18nConfig,
  type CreateGTParams,
} from 'gt-i18n/internal';
import type { LocaleProperties } from '@generaltranslation/format';
import { getLocale } from './browser.js';
import { getLocaleDirection, resolveLocale } from './config.js';
import { requestMissingTranslation } from './devHotReload.js';
import { getFormatLocales } from './format.js';
import { requiresTranslation } from './lookup.js';
import { getGTState, type GTState } from './state.svelte.js';

export function messageParams(getState: () => GTState): CreateGTParams {
  return {
    getLocale: () => getState().locale,
    lookupTranslation(tree, options) {
      const locale = options.$locale;
      if (!requiresTranslation(locale)) return;
      const state = getState();
      const translation = state.lookupTranslation(locale, tree, options);
      if (process.env.NODE_ENV !== 'production' && translation == null) {
        requestMissingTranslation(state, locale, tree, options);
      }
      return translation;
    },
  };
}

/** Returns a template tag that follows the nearest provider's locale. */
export function useGT(): GT {
  const state = getGTState();
  return createGT(messageParams(() => state));
}

/** Renders messages with the nearest provider's translations. */
export function useMessages(): M {
  const state = getGTState();
  return createMessages(messageParams(() => state));
}

/**
 * Loads a tag bound to one locale.
 * @param locale - The request locale on the server. Defaults to the active locale in the browser.
 */
export function getGT(locale = getLocale()): Promise<GT> {
  return loadGT({ locale: resolveLocale(locale) });
}

/**
 * Loads a message renderer bound to one locale.
 * @param locale - The request locale on the server. Defaults to the active locale in the browser.
 */
export function getMessages(locale = getLocale()): Promise<M> {
  return loadMessages({ locale: resolveLocale(locale) });
}

export function useCustomMapping() {
  return getI18nConfig().getCustomMapping();
}

export function useFormatLocales(): { readonly current: string[] } {
  const state = getGTState();
  return {
    get current() {
      return getFormatLocales(state.locale).map((locale) =>
        getI18nConfig().resolveCanonicalLocale(locale)
      );
    },
  };
}

/**
 * Returns the active locale as a reactive `current` property.
 *
 * @example
 * ```svelte
 * <script>
 *   const locale = useLocale();
 * </script>
 *
 * <html lang={locale.current}>
 * ```
 */
export function useLocale(): { readonly current: string } {
  const state = getGTState();
  return {
    get current() {
      return state.locale;
    },
  };
}

/**
 * Returns the text direction, `'ltr'` or `'rtl'`, of `locale` or, by
 * default, of the active locale, as a reactive `current` property. Call it
 * during component initialization; `current` updates when the locale
 * changes.
 *
 * @param locale - Fixed BCP 47 locale tag or configured alias to inspect instead of the active locale.
 *
 * @example
 * ```svelte
 * <script>
 *   const dir = useLocaleDirection();
 * </script>
 *
 * <article dir={dir.current}>...</article>
 * ```
 */
export function useLocaleDirection(locale?: string): {
  readonly current: 'ltr' | 'rtl';
} {
  const state = getGTState();
  return {
    get current() {
      return getLocaleDirection(locale ?? state.locale);
    },
  };
}

/**
 * Returns the properties of `locale` or, by default, of the active locale,
 * such as its `name` and `nativeName`, as a reactive `current` property.
 * Call it during component initialization; `current` updates when the
 * locale changes.
 *
 * @param locale - Fixed BCP 47 locale tag or configured alias to inspect instead of the active locale.
 *
 * @example
 * ```svelte
 * <script>
 *   const properties = useLocaleProperties();
 * </script>
 *
 * <p>{properties.current.nativeName}</p>
 * ```
 */
export function useLocaleProperties(locale?: string): {
  readonly current: LocaleProperties;
} {
  const state = getGTState();
  // Keeps `current` the same object until the locale changes.
  let cached: { locale: string; properties: LocaleProperties } | undefined;
  return {
    get current() {
      const resolvedLocale = locale ?? state.locale;
      if (cached?.locale !== resolvedLocale) {
        cached = {
          locale: resolvedLocale,
          properties: getI18nConfig().getLocaleProperties(resolvedLocale),
        };
      }
      return cached.properties;
    },
  };
}

/**
 * Returns the default locale configured with `initializeGT()`. It does not
 * change, so it can be called anywhere after `initializeGT()`, including on
 * the server.
 */
export function useDefaultLocale(): string {
  return getI18nConfig().getDefaultLocale();
}

/**
 * Returns the supported locales configured with `initializeGT()`, including
 * the default locale. They do not change, so it can be called anywhere after
 * `initializeGT()`, including on the server.
 *
 * @example
 * ```svelte
 * <script>
 *   const locales = useLocales();
 * </script>
 *
 * {#each locales as locale}<option value={locale}>{locale}</option>{/each}
 * ```
 */
export function useLocales(): readonly string[] {
  return getI18nConfig().getLocales();
}

/**
 * Returns a function that switches the locale. The current content stays
 * on screen until the new locale's translations have loaded.
 */
export function useSetLocale(): (locale: string | string[]) => Promise<void> {
  const state = getGTState();
  return (locale) => state.setLocale(locale);
}
