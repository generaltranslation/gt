import { getI18nConfig, type ConfiguredLocale } from 'gt-i18n/internal';
import { createInvalidRequestLocaleWarning } from '../errors/request';

function determineSupportedLocale(
  locale: unknown
): ConfiguredLocale | undefined {
  if (typeof locale !== 'string' || locale.length === 0) return undefined;
  return getI18nConfig().determineLocale(locale);
}

function warnInvalidLocale(locale: string, defaultLocale: string) {
  if (
    process.env._GENERALTRANSLATION_DISABLE_INVALID_LOCALE_WARNING === 'true'
  ) {
    return;
  }

  console.warn(createInvalidRequestLocaleWarning(locale, defaultLocale));
}

export function resolveLocaleOrDefault(locale: unknown): ConfiguredLocale {
  const supportedLocale = determineSupportedLocale(locale);
  if (supportedLocale) return supportedLocale;

  const defaultLocale = getI18nConfig().getDefaultLocale();
  if (typeof locale === 'string' && locale.length > 0) {
    warnInvalidLocale(locale, defaultLocale);
  }
  return defaultLocale;
}

/**
 * Checks whether a locale is valid and supported by the current gt-next config.
 *
 * Use this when route params or other request inputs should be rejected instead
 * of falling back to the default locale.
 *
 * @param locale - The locale candidate to validate.
 * @returns True when the locale resolves to one of the configured locales.
 */
export function isLocaleSupported(locale: unknown): boolean {
  return determineSupportedLocale(locale) !== undefined;
}
