import { getI18nConfig } from '@generaltranslation/react-core/pure';
import { getCookieValue } from '@generaltranslation/web/request';

/**
 * Read the locale cookie during client initialization, then the browser's
 * languages for visitors without one, such as a static SPA's first visit.
 * With localeRouting, the pathname locale wins: SPA roots and visits with a
 * stale cookie have no server state to correct it.
 */
export function determineLocaleClient(pathLocale: string | undefined): string {
  if (pathLocale) return pathLocale;
  const i18nConfig = getI18nConfig();
  const localeCookieName = i18nConfig.getLocaleCookieName();
  const candidates: string[] = [];

  const cookie = getCookieValue(document.cookie, localeCookieName);
  if (cookie) candidates.push(cookie);
  candidates.push(...navigator.languages);

  if (candidates.length === 0) {
    console.warn(
      'gt-tanstack-start(client): no locales could be determined for this request'
    );
  }

  return i18nConfig.resolveSupportedLocale(candidates);
}
