import {
  getBrowserCookieValue,
  setBrowserCookieValue,
} from '@generaltranslation/web/client';
import { getI18nConfig, type ConfiguredLocale } from 'gt-i18n/internal';
import type { CreateGTOptions } from '../types';
import { localeCookie } from './config';

export function createCookieBackedLocale(
  { locale, translations }: CreateGTOptions,
  reload: boolean,
  isBrowserState: () => boolean
) {
  const config = getI18nConfig();
  const localeCookieName = localeCookie.getName();
  const browser = typeof document !== 'undefined';
  const preferences =
    typeof window === 'undefined' ? [] : (window.navigator?.languages ?? []);
  const readCookie = () => getBrowserCookieValue(localeCookieName);
  const fallback = config.resolveSupportedLocale(locale);
  let savedCookie = readCookie();
  let startingSPA = reload;
  let current =
    !browser || translations !== undefined
      ? fallback
      : config.resolveSupportedLocale([
          ...(typeof locale === 'string' ? [locale] : (locale ?? [])),
          savedCookie ?? '',
          ...preferences,
        ]);

  function persist() {
    // A newer cookie may have arrived while the SPA loaded its initial catalog.
    if (!startingSPA || readCookie() === savedCookie) {
      setBrowserCookieValue(localeCookieName, current);
    }
    startingSPA = false;
    if (browser && document.documentElement) {
      document.documentElement.lang = config.resolveCanonicalLocale(current);
      document.documentElement.dir = config.getLocaleDirection(current);
    }
    // Browsers can silently ignore the write. Only a later external change overrides the selection.
    savedCookie = readCookie();
  }

  return {
    get committed() {
      return current;
    },
    persist,
    getLocale() {
      // A hydration snapshot and module-level SPA translations belong to one fixed locale.
      if (!browser || reload || translations !== undefined || !isBrowserState())
        return current;
      const cookie = readCookie();
      if (cookie === savedCookie) return current;
      return cookie ? config.resolveSupportedLocale(cookie) : fallback;
    },
    setLocale(next: ConfiguredLocale) {
      if (reload) {
        setBrowserCookieValue(localeCookieName, next);
        window.location.reload();
      } else {
        current = next;
        if (isBrowserState()) persist();
      }
    },
  };
}
