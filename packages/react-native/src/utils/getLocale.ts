import { getReadonlyConditionStore } from '@generaltranslation/react-core/pure';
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
 * The locale the app renders in, which the condition store that
 * `initializeGT()` created keeps. When a store key is given, the locale saved
 * under the key, then the device's languages.
 */
export function getLocale({ localeStoreKey }: GetLocaleParams = {}): string {
  if (localeStoreKey === undefined) {
    return getReadonlyConditionStore().getLocale();
  }
  return getBaseI18nConfig().resolveSupportedLocale(
    readNativeLocales(localeStoreKey)
  );
}
