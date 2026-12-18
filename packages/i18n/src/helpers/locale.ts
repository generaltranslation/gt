import { getConditionStore } from '../condition-store/singleton-operations';
import { getI18nConfig } from '../i18n-config/singleton-operations';

/**
 * Get the current locale
 * @returns The current locale
 *
 * @example
 * const locale = getLocale();
 * console.log(locale); // 'en-US'
 */
export function getLocale() {
  return getConditionStore().getLocale();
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
  return getI18nConfig().getLocales();
}

/**
 * Get the default locale
 * @returns The default locale
 *
 * @example
 * const defaultLocale = getDefaultLocale();
 * console.log(defaultLocale); // 'en-US'
 */
export function getDefaultLocale(): string {
  return getI18nConfig().getDefaultLocale();
}

/**
 * Get the locale properties
 * @param locale - The locale to get the properties for. When not provided, uses the current locale.
 * @returns The locale properties
 *
 * @example
 * const localeProperties = getLocaleProperties();
 *
 * @example
 * const localeProperties = getLocaleProperties('en-US');
 */
export function getLocaleProperties(
  /** @defaultValue getLocale() */
  locale = getLocale()
) {
  return getI18nConfig().getLocaleProperties(locale);
}

/**
 * Resolve a locale to its canonical locale code using the configured custom mapping.
 * @param locale - The locale to resolve.
 * @returns The canonical locale code.
 *
 * @example
 * const canonicalLocale = resolveCanonicalLocale('brand-french');
 * console.log(canonicalLocale); // 'fr-FR'
 */
export function resolveCanonicalLocale(locale: string) {
  return getI18nConfig().resolveCanonicalLocale(locale);
}
