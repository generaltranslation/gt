import {
  getI18nConfig,
  readPublishedConditions,
} from '@generaltranslation/react-core/pure';
import { getI18nConfig as getBaseI18nConfig } from 'gt-i18n/internal';
import { getNativeLocales } from './getNativeLocales';
import { nativeStoreGet } from './nativeStore';

export type GetLocaleParams = {
  localeStoreKey?: string;
};

/** The saved locale, then the device's languages. */
export function readNativeLocales(localeStoreKey: string): string[] {
  const savedLocale = nativeStoreGet(localeStoreKey);
  return [...(savedLocale ? [savedLocale] : []), ...getNativeLocales()];
}

/**
 * The locale on screen, under a mounted `<GTProvider>`. With none mounted, or
 * when a store key is given, the locale saved under the key, then the device's
 * languages.
 */
export function getLocale({ localeStoreKey }: GetLocaleParams = {}): string {
  const provider =
    localeStoreKey === undefined ? readPublishedConditions() : undefined;
  if (provider) return provider.locale;
  return getBaseI18nConfig().resolveSupportedLocale(
    readNativeLocales(localeStoreKey ?? getI18nConfig().getLocaleCookieName())
  );
}
