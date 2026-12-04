import { intlCache } from '../cache/IntlCache';

type DisplayNames = { of(code: string): string | undefined };

const NO_NAMES: DisplayNames = { of: () => undefined };

/**
 * The display names in the first of `locales` that the runtime has names in.
 * With none, `Intl.DisplayNames` would name things in the language of the
 * host, which differs between a server and a browser: there are then no
 * names, and the caller falls back to the code.
 */
export function displayNamesIn(
  locales: readonly (string | undefined)[],
  type: 'language' | 'region' | 'script'
): DisplayNames {
  const supported = Intl.DisplayNames.supportedLocalesOf(
    locales.filter((locale): locale is string => Boolean(locale))
  );
  return supported.length
    ? intlCache.get('DisplayNames', supported, { type })
    : NO_NAMES;
}
