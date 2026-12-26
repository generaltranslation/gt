import { getCookieValue } from './getCookieValue';
import { parseAcceptLanguage } from './request';

/** Cookies take priority, but the caller decides which candidates are supported. */
export function getRequestLocaleCandidates(
  headers: { get(name: string): string | null },
  cookieName: string
): string[] {
  const cookie = getCookieValue(headers.get('cookie'), cookieName);
  const languages = parseAcceptLanguage(headers.get('accept-language'));
  return cookie ? [cookie, ...languages] : languages;
}
