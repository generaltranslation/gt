import type { LocaleMatcher } from '../intl/localeConfig';

/** A canonicalized locale tag prepared for matching. */
export type MatchLocale = {
  tag: string;
  language: string;
  /** The maximized script subtag, or '' when none can be derived. */
  script: string;
};

/** The requested locale that produced a match, and the available locale it matched. */
type LocaleMatch<R extends MatchLocale, A extends MatchLocale> = {
  requested: R;
  available: A;
};

/** RFC 4647 §3.4 truncation: drop the last subtag, plus a single-character subtag left trailing. */
function truncateTag(tag: string): string | undefined {
  const subtags = tag.split('-');
  subtags.pop();
  if (subtags.length > 1 && subtags[subtags.length - 1]?.length === 1) {
    subtags.pop();
  }
  return subtags.length ? subtags.join('-') : undefined;
}

/**
 * RFC 4647 §3.4 Lookup. Tags are canonicalized by the caller, so equality is
 * case-exact. With `sameScript`, a match must also share the maximized script.
 */
function lookupLocale<R extends MatchLocale, A extends MatchLocale>(
  requested: readonly R[],
  available: readonly A[],
  sameScript: boolean
): LocaleMatch<R, A> | undefined {
  for (const requestedLocale of requested) {
    for (
      let range: string | undefined = requestedLocale.tag;
      range;
      range = truncateTag(range)
    ) {
      const match = available.find(
        (locale) =>
          locale.tag === range &&
          (!sameScript || locale.script === requestedLocale.script)
      );
      if (match) return { requested: requestedLocale, available: match };
    }
  }
  return undefined;
}

/**
 * Picks the configured locale that best matches the requested locales, in
 * the user's priority order. `lookup` is RFC 4647 Lookup; `best fit` runs
 * Lookup per requested language and maximized script, in the order they are
 * first requested, among locales with that script, then accepts any
 * same-language locale with that script (UTS #35: a region difference is
 * acceptable, a script difference is not). Only when no locale shares a
 * requested script does Lookup's truncation to another script apply, so
 * `zh-TW` prefers `zh-Hant` over `zh`.
 * @internal
 */
export function _determineLocale<R extends MatchLocale, A extends MatchLocale>(
  requested: readonly R[],
  available: readonly A[],
  localeMatcher: LocaleMatcher
): LocaleMatch<R, A> | undefined {
  if (localeMatcher === 'lookup')
    return lookupLocale(requested, available, false);
  const languages = Array.from(
    new Set(requested.map(({ language }) => language))
  );
  for (const language of languages) {
    const requestedLanguage = requested.filter(
      (locale) => locale.language === language
    );
    const availableLanguage = available.filter(
      (locale) => locale.language === language
    );
    const requestedByScript = new Map<string, [R, ...R[]]>();
    for (const locale of requestedLanguage) {
      const requestedScript = requestedByScript.get(locale.script);
      if (requestedScript) requestedScript.push(locale);
      else requestedByScript.set(locale.script, [locale]);
    }
    for (const [script, requestedScript] of Array.from(requestedByScript)) {
      const match = lookupLocale(requestedScript, availableLanguage, true);
      if (match) return match;
      const scriptMatch = availableLanguage.find(
        (locale) => locale.script === script
      );
      if (scriptMatch) {
        return { requested: requestedScript[0], available: scriptMatch };
      }
    }
    const truncated = lookupLocale(requestedLanguage, availableLanguage, false);
    if (truncated) return truncated;
  }
  return undefined;
}
