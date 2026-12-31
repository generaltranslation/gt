/**
 * Read and decode a value from a Cookie header or document.cookie string.
 */
export function getCookieValue(
  cookieHeader: string | null | undefined,
  cookieName: string
): string | undefined {
  const prefix = `${cookieName}=`;
  const cookie = cookieHeader
    ?.split(';')
    .map((value) => value.trim())
    .find((value) => value.startsWith(prefix));
  if (!cookie) return undefined;

  const value = cookie.slice(prefix.length);
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
