import {
  useInternalLocaleSelector,
  useSetLocale,
} from '@generaltranslation/react-core/hooks';

/**
 * Gets the list of properties for using a locale selector.
 * Provides locale management utilities for the application.
 *
 * @param locales - Explicit list of BCP 47 locale codes to expose, preserving order. Defaults to the configured locales sorted alphabetically by nativeNameWithRegionCode.
 *
 * @returns {Object} An object containing locale-related utilities:
 * @returns {string} return.locale - The currently selected locale.
 * @returns {string[]} return.locales - The list of all available locales.
 * @returns {function} return.setLocale - Function to update the current locale.
 * @returns {(locale: string) => LocaleProperties} return.getLocaleProperties - Function to retrieve properties for a given locale.
 */
export function useLocaleSelector(locales?: string[]) {
  const setLocale = useSetLocale();
  return { setLocale, ...useInternalLocaleSelector(locales) };
}
