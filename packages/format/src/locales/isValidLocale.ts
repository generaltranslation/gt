import { intlCache } from '../cache/IntlCache';
import { getCustomLocaleCode, type CustomMapping } from './customLocaleMapping';

const scriptExceptions = new Set([
  'Cham',
  'Jamo',
  'Kawi',
  'Lisu',
  'Toto',
  'Thai',
]);

// According to BCP 47, the range qaa-qtz is reserved for private-use language codes
const isCustomLanguage = (language: string) => {
  return language >= 'qaa' && language <= 'qtz';
};

// Locale strings can come from requests (headers, cookies, paths), so the memo is capped.
const maxValidityCacheSize = 1000;
const validityCache = new Map<string, boolean>();

/**
 * Checks if a given BCP 47 language code is valid.
 * @param {string} code - The BCP 47 language code to validate.
 * @param {CustomMapping} [customMapping] - The custom mapping to use for validation.
 * @returns {boolean} True if the BCP 47 code is valid, false otherwise.
 * @internal
 */
export const _isValidLocale = (
  locale: string,
  customMapping?: CustomMapping
): boolean => {
  // Use the canonical code from custom mappings when one is configured.
  locale = getCustomLocaleCode(customMapping, locale) || locale;

  let isValid = validityCache.get(locale);
  if (isValid === undefined) {
    isValid = validateLocaleCode(locale);
    if (validityCache.size >= maxValidityCacheSize) {
      validityCache.delete(validityCache.keys().next().value!);
    }
    validityCache.set(locale, isValid);
  }
  return isValid;
};

// Whether a language, region or script is known is read from the display names of one locale: a subtag without a name there is unknown. CLDR names every subtag in English, and in no other language, so a locale's own names would reject real tags such as jv-Java. The names are only tested for, never shown, and this is no fallback for a missing locale.
const SUBTAG_NAMES_LOCALE = 'en';

const validateLocaleCode = (locale: string): boolean => {
  try {
    const localeObject = intlCache.get('Locale', locale);
    const { language, region, script } = localeObject;
    const partCount = 1 + Number(Boolean(region)) + Number(Boolean(script));
    // Legacy tags can expand subtags (sh -> sr-Latn, cnr -> sr-ME). Validate
    // the parsed shape without changing the application's configured identity.
    if (
      locale.split('-').length !== partCount &&
      localeObject.toString().split('-').length !== partCount
    )
      return false;
    const displayLanguageNames = intlCache.get(
      'DisplayNames',
      [SUBTAG_NAMES_LOCALE],
      {
        type: 'language',
      }
    );
    if (
      displayLanguageNames.of(language) === language &&
      !isCustomLanguage(language)
    )
      return false;
    if (region) {
      const displayRegionNames = intlCache.get(
        'DisplayNames',
        [SUBTAG_NAMES_LOCALE],
        {
          type: 'region',
        }
      );
      if (displayRegionNames.of(region) === region) return false;
    }
    if (script) {
      const displayScriptNames = intlCache.get(
        'DisplayNames',
        [SUBTAG_NAMES_LOCALE],
        {
          type: 'script',
        }
      );
      if (
        displayScriptNames.of(script) === script &&
        !scriptExceptions.has(script)
      )
        return false;
    }
    return true;
  } catch {
    return false;
  }
};

/**
 * Standardizes a BCP 47 locale to ensure correct formatting.
 * @param {string} locale - The BCP 47 locale to standardize.
 * @returns {string} The standardized BCP 47 locale, or the input string if it cannot be standardized.
 * @internal
 */
export const _standardizeLocale = (locale: string): string => {
  try {
    return Intl.getCanonicalLocales(locale)[0];
  } catch {
    return locale;
  }
};
