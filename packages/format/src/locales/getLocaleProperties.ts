import { defaultEmoji } from './getLocaleEmoji';
import { _isValidLocale, _standardizeLocale } from './isValidLocale';
import { _getLocaleEmoji } from './getLocaleEmoji';
import { intlCache } from '../cache/IntlCache';
import { displayNamesIn, languageDisplayName } from './displayNames';
import { CustomMapping } from './customLocaleMapping';
import { _resolveCanonicalLocale } from './resolveCanonicalLocale';

export type LocaleProperties = {
  /** Standardized BCP 47 locale tag (for example, 'de-AT' or 'es'). */
  code: string;
  /** Full locale display name formatted in the configured defaultLocale. */
  name: string;
  /** Full locale display name formatted in the locale itself. */
  nativeName: string;
  /** Primary ISO 639 language subtag (for example, 'de'). */
  languageCode: string;
  /** Language display name in defaultLocale without region or script qualifiers. */
  languageName: string;
  /** Language display name in the locale itself without region or script qualifiers. */
  nativeLanguageName: string;
  /** Language display name in defaultLocale paired with the input region code when present. */
  nameWithRegionCode: string;
  /** Language display name in the locale itself paired with the input region code when present. */
  nativeNameWithRegionCode: string;
  /** Region subtag, maximized via Intl.Locale when omitted from the input tag. */
  regionCode: string;
  /** Region display name in defaultLocale. */
  regionName: string;
  /** Region display name in the locale itself. */
  nativeRegionName: string;
  /** ISO 15924 script subtag, maximized via Intl.Locale when omitted from the input tag. */
  scriptCode: string;
  /** Script display name in defaultLocale. */
  scriptName: string;
  /** Script display name in the locale itself. */
  nativeScriptName: string;
  /** Locale tag with likely script and region subtags added (for example, 'de-Latn-AT'). */
  maximizedCode: string;
  /** Display name for maximizedCode in defaultLocale. */
  maximizedName: string;
  /** Display name for maximizedCode in the locale itself. */
  nativeMaximizedName: string;
  /** Locale tag with likely subtags removed (for example, 'de' for 'de-DE', 'de-AT' for 'de-AT'). */
  minimizedCode: string;
  /** Display name for minimizedCode in defaultLocale. */
  minimizedName: string;
  /** Display name for minimizedCode in the locale itself. */
  nativeMinimizedName: string;
  /** Emoji for the locale, with overrides for some regions. */
  emoji: string;
};

/**
 * Creates a set of custom locale properties from a custom mapping.
 *
 * @param lArray - An array of locale codes to search for in the custom mapping.
 * @param customMapping - Optional custom mapping of locale codes to names.
 * @returns A partial set of locale properties, or undefined if no custom mapping is provided.
 */
export function createCustomLocaleProperties(
  lArray: string[],
  customMapping?: CustomMapping
): Partial<LocaleProperties> | undefined {
  if (!customMapping) return undefined;

  let merged: Partial<LocaleProperties> = {};
  for (const l of lArray) {
    const value = customMapping[l];
    if (value) {
      if (typeof value === 'string') {
        merged.name ||= value;
      } else {
        merged = { ...value, ...merged };
      }
    }
  }
  return merged;
}

/**
 * @internal
 */
export function _getLocaleProperties(
  locale: string,
  defaultLocale: string | undefined,
  customMapping?: CustomMapping
): LocaleProperties {
  // Check for canonical locale
  const aliasedLocale = locale;
  // Override locale with canonical locale
  locale = _resolveCanonicalLocale(locale, customMapping);

  try {
    const standardizedLocale = _standardizeLocale(locale); // "de-AT"

    const localeObject = intlCache.get('Locale', locale);
    const languageCode = localeObject.language; // "de"

    const customLocaleProperties = createCustomLocaleProperties(
      [aliasedLocale, locale, standardizedLocale, languageCode],
      customMapping
    );

    const baseRegion = localeObject.region; // "AT"

    const maximizedLocale = localeObject.maximize();
    const maximizedCode = maximizedLocale.toString(); // "de-Latn-AT"
    const regionCode =
      localeObject.region ||
      customLocaleProperties?.regionCode ||
      maximizedLocale.region ||
      ''; // "AT"
    const scriptCode =
      localeObject.script ||
      customLocaleProperties?.scriptCode ||
      maximizedLocale.script ||
      ''; // "Latn"

    const minimizedLocale = localeObject.minimize();
    const minimizedCode = minimizedLocale.toString(); // "de-AT"

    // Language names (default and native)

    const defaultLanguageOrder = [defaultLocale, locale];
    const nativeLanguageOrder = [locale, defaultLocale];

    const languageNames = displayNamesIn(defaultLanguageOrder, 'language');
    const nativeLanguageNames = displayNamesIn(nativeLanguageOrder, 'language');

    const customName = customLocaleProperties?.name;
    const customNativeName =
      customLocaleProperties?.nativeName || customLocaleProperties?.name;

    const name =
      customName || languageDisplayName(languageNames, standardizedLocale); // "Austrian German"
    const nativeName =
      customNativeName ||
      languageDisplayName(nativeLanguageNames, standardizedLocale); // "Österreichisches Deutsch"

    const maximizedName =
      customLocaleProperties?.maximizedName ||
      customName ||
      languageDisplayName(languageNames, maximizedCode); // "Austrian German (Latin)"
    const nativeMaximizedName =
      customLocaleProperties?.nativeMaximizedName ||
      customNativeName ||
      languageDisplayName(nativeLanguageNames, maximizedCode); // "Österreichisches Deutsch (Lateinisch)"

    const minimizedName =
      customLocaleProperties?.minimizedName ||
      customName ||
      languageDisplayName(languageNames, minimizedCode); // "Austrian German", but for "de-DE" would just be "German"
    const nativeMinimizedName =
      customLocaleProperties?.nativeMinimizedName ||
      customNativeName ||
      languageDisplayName(nativeLanguageNames, minimizedCode); // "Österreichisches Deutsch", but for "de-DE" would just be "Deutsch"

    const languageName =
      customLocaleProperties?.languageName ||
      customName ||
      languageDisplayName(languageNames, languageCode); // "German"
    const nativeLanguageName =
      customLocaleProperties?.nativeLanguageName ||
      customNativeName ||
      languageDisplayName(nativeLanguageNames, languageCode); // "Deutsch"

    const nameWithRegionCode =
      customLocaleProperties?.nameWithRegionCode ||
      (baseRegion ? `${languageName} (${baseRegion})` : name); // German (AT)
    const nativeNameWithRegionCode =
      customLocaleProperties?.nativeNameWithRegionCode ||
      (baseRegion ? `${nativeLanguageName} (${baseRegion})` : nativeName) ||
      nameWithRegionCode; // "Deutsch (AT)"

    // Region names (default and native)

    const regionNames = displayNamesIn(defaultLanguageOrder, 'region');
    const nativeRegionNames = displayNamesIn(nativeLanguageOrder, 'region');

    const regionName =
      customLocaleProperties?.regionName ||
      (regionCode ? regionNames.of(regionCode) : '') ||
      ''; // "Austria"
    const nativeRegionName =
      customLocaleProperties?.nativeRegionName ||
      (regionCode ? nativeRegionNames.of(regionCode) : '') ||
      ''; // "Österreich"

    // Script names (default and native)

    const scriptNames = displayNamesIn(defaultLanguageOrder, 'script');
    const nativeScriptNames = displayNamesIn(nativeLanguageOrder, 'script');

    const scriptName =
      customLocaleProperties?.scriptName ||
      (scriptCode ? scriptNames.of(scriptCode) : '') ||
      ''; // "Latin"
    const nativeScriptName =
      customLocaleProperties?.nativeScriptName ||
      (scriptCode ? nativeScriptNames.of(scriptCode) : '') ||
      ''; // "Lateinisch"

    // Emoji

    const emoji =
      customLocaleProperties?.emoji ||
      _getLocaleEmoji(standardizedLocale, customMapping);

    return {
      code: standardizedLocale,
      name,
      nativeName,
      maximizedCode,
      maximizedName,
      nativeMaximizedName,
      minimizedCode,
      minimizedName,
      nativeMinimizedName,
      languageCode,
      languageName,
      nativeLanguageName,
      nameWithRegionCode,
      nativeNameWithRegionCode,
      regionCode,
      regionName,
      nativeRegionName,
      scriptCode,
      scriptName,
      nativeScriptName,
      emoji,
    };
  } catch {
    let code = _isValidLocale(locale) ? _standardizeLocale(locale) : locale;
    const codeParts = code.split('-');
    let languageCode = codeParts[0] || code;
    let regionCode = codeParts.length > 2 ? codeParts[2]! : codeParts[1] || '';
    let scriptCode = codeParts[3] || '';

    const customLocaleProperties = createCustomLocaleProperties(
      [code, languageCode],
      customMapping
    );

    code = customLocaleProperties?.code || code;
    const name = customLocaleProperties?.name || code;
    const nativeName = customLocaleProperties?.nativeName || name;

    const maximizedCode = customLocaleProperties?.maximizedCode || code;
    const maximizedName = customLocaleProperties?.maximizedName || name;
    const nativeMaximizedName =
      customLocaleProperties?.nativeMaximizedName || nativeName;

    const minimizedCode = customLocaleProperties?.minimizedCode || code;
    const minimizedName = customLocaleProperties?.minimizedName || name;
    const nativeMinimizedName =
      customLocaleProperties?.nativeMinimizedName || nativeName;

    languageCode = customLocaleProperties?.languageCode || languageCode;
    const languageName = customLocaleProperties?.languageName || name;
    const nativeLanguageName =
      customLocaleProperties?.nativeLanguageName || nativeName;

    regionCode = customLocaleProperties?.regionCode || regionCode;
    const regionName = customLocaleProperties?.regionName || '';
    const nativeRegionName = customLocaleProperties?.nativeRegionName || '';

    scriptCode = customLocaleProperties?.scriptCode || scriptCode;
    const scriptName = customLocaleProperties?.scriptName || '';
    const nativeScriptName = customLocaleProperties?.nativeScriptName || '';

    const nameWithRegionCode =
      customLocaleProperties?.nameWithRegionCode ||
      (regionName ? `${languageName} (${regionName})` : name);
    const nativeNameWithRegionCode =
      customLocaleProperties?.nativeNameWithRegionCode ||
      (nativeRegionName
        ? `${nativeLanguageName} (${nativeRegionName})`
        : nativeName);

    const emoji = customLocaleProperties?.emoji || defaultEmoji;

    return {
      code,
      name,
      nativeName,
      maximizedCode,
      maximizedName,
      nativeMaximizedName,
      minimizedCode,
      minimizedName,
      nativeMinimizedName,
      languageCode,
      languageName,
      nativeLanguageName,
      nameWithRegionCode,
      nativeNameWithRegionCode,
      regionCode,
      regionName,
      nativeRegionName,
      scriptCode,
      scriptName,
      nativeScriptName,
      emoji,
    };
  }
}
