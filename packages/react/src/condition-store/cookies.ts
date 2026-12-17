import {
  getBrowserCookieValue,
  setBrowserCookieValue,
} from '@generaltranslation/web/request';
import { oncePerTask } from './oncePerTask';

const cookieValues = /* @__PURE__ */ oncePerTask(
  () => new Map<string, string | undefined>()
);

/**
 * Minimally parses a cookie value for a given cookie name
 * @param cookieName - The name of the cookie
 * @returns The locale from the cookie or undefined if not found or invalid
 */
export function getCookieValue({
  cookieName,
}: {
  cookieName: string;
}): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const values = cookieValues.get();
  if (!values.has(cookieName)) {
    values.set(cookieName, getBrowserCookieValue(cookieName));
  }
  return values.get(cookieName);
}

/**
 * Sets a cookie value for a given cookie name
 * @param cookieName - The name of the cookie
 * @param value - The value to set
 * @returns The value that was set
 */
export function setCookieValue({
  cookieName,
  value,
}: {
  cookieName: string;
  value: string;
}): void {
  if (typeof document === 'undefined') return;
  setBrowserCookieValue(cookieName, value);
  cookieValues.clear();
}
