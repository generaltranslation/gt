import { intlCache } from '../cache/IntlCache';

type DisplayNames = { of(code: string): string | undefined };

const NO_NAMES: DisplayNames = { of: (code) => code };

// Chromium can return the code even when asked for these languages in English.
export function languageDisplayName(names: DisplayNames, code: string): string {
  const name = names.of(code);
  if (name && name !== code) return name;
  if (code === 'grc') return 'Ancient Greek';
  if (code === 'zgh') return 'Standard Moroccan Tamazight';
  return code;
}

// Asking the runtime which locales it has names in costs as much as reading a name. Locale strings can come from requests, so the memo is capped.
const maxSupportedLocales = 1000;
const supportedLocales = new Map<string, string[]>();

/**
 * Use the first supported display locale, then a known language name or the
 * code, so a server and browser never fall back to different host languages.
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
  const names = supported.length
    ? intlCache.get('DisplayNames', supported, { type })
    : NO_NAMES;
  return type === 'language'
    ? { of: (code) => languageDisplayName(names, code) }
    : names;
}
