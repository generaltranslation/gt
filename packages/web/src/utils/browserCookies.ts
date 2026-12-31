import { getCookieValue } from './getCookieValue';

/**
 * Reads and decodes a browser cookie without accessing `document` during SSR.
 *
 * @param cookieName - Exact cookie name to read.
 * @returns The decoded cookie value, or `undefined` outside a browser or when
 * the cookie is absent.
 */
export function getBrowserCookieValue(cookieName: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  let cookies: string;
  try {
    cookies = document.cookie;
  } catch {
    // Sandboxed documents can deny cookie access even when document exists.
    return undefined;
  }
  return getCookieValue(cookies, cookieName);
}

/**
 * Writes a path-wide browser session cookie without accessing `document`
 * during SSR.
 *
 * The serialized form intentionally matches the existing GT React browser
 * store so all web runtimes share the same cookie contract.
 *
 * @param cookieName - Cookie name to write.
 * @param value - Raw cookie value to persist.
 */
export function setBrowserCookieValue(cookieName: string, value: string): void {
  if (typeof document === 'undefined') return;
  try {
    document.cookie = `${cookieName}=${value};path=/`;
  } catch {
    // A blocked cookie must not interrupt an in-memory locale change.
  }
}
