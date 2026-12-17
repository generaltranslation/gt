import { getWritableConditionStore } from '../condition-store/singleton-operations';
import { getActiveI18nConfig } from '../i18n-config/singleton-operations';

/**
 * Get the current locale
 * @returns The current locale
 *
 * @example
 * const locale = getLocale();
 * console.log(locale); // 'en-US'
 */
export function getLocale() {
  return getWritableConditionStore().getLocale();
}

/**
 * Get the current region
 * @returns The current region, or undefined if no region is set
 *
 * @example
 * const region = getRegion();
 * console.log(region); // 'US' or undefined
 */
export function getRegion() {
  return getWritableConditionStore().getRegion();
}

/**
 * Get the configured locales
 * @returns The configured locales
 *
 * @example
 * const locales = getLocales();
 * console.log(locales); // ['en-US', 'es-ES']
 */
export function getLocales() {
  return getActiveI18nConfig().getLocales();
}

/**
 * Get the default locale
 * @returns The default locale
 *
 * @example
 * const defaultLocale = getDefaultLocale();
 * console.log(defaultLocale); // 'en-US'
 */
export function getDefaultLocale() {
  return getActiveI18nConfig().getDefaultLocale();
}

/**
 * Get the locale properties
 * @param {string} [locale] - The locale to get the properties for. When not provided, uses the current locale.
 * @returns The locale properties
 *
 * @example
 * const localeProperties = getLocaleProperties();
 *
 * @example
 * const localeProperties = getLocaleProperties('en-US');
 */
export function getLocaleProperties(locale = getLocale()) {
  return getActiveI18nConfig().getLocaleProperties(locale);
}

/**
 * Resolve a locale to its canonical locale code using the configured custom mapping.
 * @param {string} locale - The locale to resolve.
 * @returns The canonical locale code.
 *
 * @example
 * const canonicalLocale = resolveCanonicalLocale('brand-french');
 * console.log(canonicalLocale); // 'fr-FR'
 */
export function resolveCanonicalLocale(locale: string) {
  return getActiveI18nConfig().resolveCanonicalLocale(locale);
}
