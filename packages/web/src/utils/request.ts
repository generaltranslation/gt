type HeaderValue = string | string[] | null | undefined;

// RFC 9110 sets no limit; browsers send a handful of entries, so 32 bounds
// the work an attacker-sized header can cause without dropping real preferences.
export const maxAcceptLanguageEntries = 32;

/**
 * Parse an Accept-Language header into locale candidates by preference.
 */
export function parseAcceptLanguage(header: HeaderValue): string[] {
  const headerValues = Array.isArray(header) ? header : [header];
  // Stops reading values once the budget is spent, however many follow.
  const entries: string[] = [];
  for (const value of headerValues) {
    const remaining = maxAcceptLanguageEntries - entries.length;
    if (remaining <= 0) break;
    entries.push(...(value?.split(',', remaining) ?? []));
  }

  return entries
    .map((entry, index) => {
      const [locale = '', ...parameters] = entry
        .split(';')
        .map((value) => value.trim());
      const qualityParameter = parameters.find((parameter) =>
        parameter.toLowerCase().startsWith('q=')
      );
      const quality = Number(qualityParameter?.slice(2) ?? 1);
      return { locale, quality, index };
    })
    .filter(
      ({ locale, quality }) =>
        locale !== '' && locale !== '*' && quality > 0 && quality <= 1
    )
    .sort((a, b) => b.quality - a.quality || a.index - b.index)
    .map(({ locale }) => locale);
}

/** Cookies take priority, but the caller decides which candidates are supported. */
export function getRequestLocaleCandidates(
  headers: { get(name: string): string | null },
  cookieName: string
): string[] {
  const cookie = getCookieValue(headers.get('cookie'), cookieName);
  const languages = parseAcceptLanguage(headers.get('accept-language'));
  return cookie ? [cookie, ...languages] : languages;
}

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
