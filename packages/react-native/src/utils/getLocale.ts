import { getConditionStore } from '@generaltranslation/react-core/pure';
import { getI18nConfig as getBaseI18nConfig } from 'gt-i18n/internal';
import { getNativeLocales } from './getNativeLocales';
import { nativeStoreGet } from './nativeStore';

export type GetLocaleParams = {
  /** Native storage key to read before falling back to device locales. When omitted, reads the active in-memory locale from the condition store. */
  localeStoreKey?: string;
};

/** The saved locale, then the device's languages. */
export function readNativeLocales(localeStoreKey: string): string[] {
  const savedLocale = nativeStoreGet(localeStoreKey);
  return [...(savedLocale ? [savedLocale] : []), ...getNativeLocales()];
}

/**
 * The locale the app renders in. With a store key, the locale saved under
 * the key, then the device's languages.
 */
export function getLocale({ localeStoreKey }: GetLocaleParams = {}): string {
  if (localeStoreKey === undefined) {
    return getConditionStore().getLocale();
  }
  return getBaseI18nConfig().resolveSupportedLocale(
    readNativeLocales(localeStoreKey)
  );
}
