import { intlCache } from '../cache/IntlCache';

type DisplayNames = { of(code: string): string | undefined };

const NO_NAMES: DisplayNames = { of: (code) => code };

/**
 * The display names in the first of `locales` the runtime has names in. With
 * none, each code is its own name: `Intl.DisplayNames` would answer in the
 * host's language, which differs between a server and a browser.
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
