import { intlCache } from '../cache/IntlCache';

type DisplayNames = { of(code: string): string | undefined };

const NO_NAMES: DisplayNames = { of: (code) => code };

// Asking the runtime which locales it has names in costs as much as reading a name. Locale strings can come from requests, so the memo is capped.
const maxSupportedLocales = 1000;
const supportedLocales = new Map<string, string[]>();

/**
 * The display names in the first of `locales` the runtime has names in. With
 * none, each code is its own name: `Intl.DisplayNames` would answer in the
 * host's language, which differs between a server and a browser.
 */
export function displayNamesIn(
  locales: readonly (string | undefined)[],
  type: 'language' | 'region' | 'script'
): DisplayNames {
  const key = JSON.stringify(locales);
  let supported = supportedLocales.get(key);
  if (!supported) {
    // oxlint-disable-next-line no-restricted-properties -- a static read builds no instance
    supported = Intl.DisplayNames.supportedLocalesOf(
      locales.filter((locale): locale is string => Boolean(locale))
    );
    if (supportedLocales.size >= maxSupportedLocales) {
      supportedLocales.delete(supportedLocales.keys().next().value!);
    }
    supportedLocales.set(key, supported);
  }
  return supported.length
    ? intlCache.get('DisplayNames', supported, { type })
    : NO_NAMES;
}
