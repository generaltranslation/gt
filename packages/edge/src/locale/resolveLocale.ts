import {
  DEFAULT_LOCALE_HEADER,
  LOCALE_TOKEN_PATTERN,
} from '../core/constants.js';
import type {
  GTSpliceManifest,
  LocaleResolution,
  LocaleResolver,
} from '../core/types.js';

const MAX_ACCEPT_LANGUAGE = 32;
const QUALITY_RE = /^q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/i;

type ParsedLocale = {
  locale: string;
  lower: string;
  language: string;
  script: string;
};

const parsedLocaleCache = new WeakMap<GTSpliceManifest, ParsedLocale[]>();

function parseLocaleTag(tag: string): ParsedLocale {
  const lower = tag.toLowerCase();
  try {
    const max = new Intl.Locale(tag).maximize();
    return {
      locale: tag,
      lower,
      language: max.language.toLowerCase(),
      script: (max.script ?? '').toLowerCase(),
    };
  } catch {
    const parts = lower.split('-');
    return {
      locale: tag,
      lower,
      language: parts[0],
      script: parts[1]?.length === 4 ? parts[1] : '',
    };
  }
}

function truncateTag(tag: string): string | undefined {
  const parts = tag.split('-');
  parts.pop();
  if (parts.length > 1 && parts[parts.length - 1].length === 1) parts.pop();
  return parts.length > 0 ? parts.join('-') : undefined;
}

function lookupLocale(
  requested: readonly ParsedLocale[],
  available: readonly ParsedLocale[],
  sameScript: boolean
): string | undefined {
  for (const req of requested) {
    for (let r: string | undefined = req.lower; r; r = truncateTag(r)) {
      const hit = available.find(
        (a) => a.lower === r && (!sameScript || a.script === req.script)
      );
      if (hit) return hit.locale;
    }
  }
  return undefined;
}

function matchBestLocale(
  requested: readonly ParsedLocale[],
  available: readonly ParsedLocale[]
): string | undefined {
  for (const lang of new Set(requested.map((loc) => loc.language))) {
    const availLang = available.filter((loc) => loc.language === lang);
    if (availLang.length === 0) continue;
    const reqLang = requested.filter((loc) => loc.language === lang);
    for (const script of new Set(reqLang.map((loc) => loc.script))) {
      const reqScript = reqLang.filter((loc) => loc.script === script);
      const hit =
        lookupLocale(reqScript, availLang, true) ??
        availLang.find((loc) => loc.script === script)?.locale;
      if (hit) return hit;
    }
    const truncated = lookupLocale(reqLang, availLang, false);
    if (truncated) return truncated;
  }
  return undefined;
}

function canonicalLocale(
  m: GTSpliceManifest,
  value: string | null | undefined
): string | undefined {
  if (value == null) return undefined;
  const tag = value.trim();
  if (!LOCALE_TOKEN_PATTERN.test(tag)) return undefined;
  const lower = tag.toLowerCase();
  return m.locales.find((loc) => loc.toLowerCase() === lower);
}

function withLocale(
  locale: string | undefined,
  vary?: readonly string[]
): LocaleResolution {
  const res: LocaleResolution = {};
  if (locale !== undefined) res.locale = locale;
  if (vary !== undefined) res.vary = vary;
  return res;
}

function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const pair of header.split(';')) {
    const sep = pair.indexOf('=');
    if (sep === -1 || pair.slice(0, sep).trim() !== name) continue;
    let val = pair.slice(sep + 1).trim();
    if (val.length >= 2 && val.startsWith('"') && val.endsWith('"')) {
      val = val.slice(1, -1);
    }
    try {
      return decodeURIComponent(val);
    } catch {
      return val;
    }
  }
  return undefined;
}

export const isI18nDisabled = (req: Request, m: GTSpliceManifest): boolean =>
  m.enableI18nCookieName !== null &&
  readCookie(req.headers.get('cookie'), m.enableI18nCookieName) === 'false';

export function fromPathPrefix(
  req: Request,
  m: GTSpliceManifest
): LocaleResolution {
  const { pathname } = new URL(req.url);
  const end = pathname.indexOf('/', 1);
  return withLocale(
    canonicalLocale(m, pathname.slice(1, end === -1 ? undefined : end))
  );
}

export const fromCookie = (
  req: Request,
  m: GTSpliceManifest
): LocaleResolution =>
  withLocale(
    canonicalLocale(m, readCookie(req.headers.get('cookie'), m.cookieName)),
    ['Cookie']
  );

export const fromHeader = (
  req: Request,
  m: GTSpliceManifest,
  headerName: string = DEFAULT_LOCALE_HEADER
): LocaleResolution =>
  withLocale(canonicalLocale(m, req.headers.get(headerName)), [headerName]);

export function fromAcceptLanguage(
  req: Request,
  m: GTSpliceManifest
): LocaleResolution {
  const header = req.headers.get('accept-language');
  if (header) {
    const weighted: Array<{ tag: string; q: number }> = [];
    for (const entry of header.split(',', MAX_ACCEPT_LANGUAGE)) {
      const [rawTag, ...params] = entry.split(';');
      const tag = rawTag.trim();
      if (!tag || tag === '*') continue;
      let q = 1;
      let valid = true;
      for (const param of params) {
        const match = QUALITY_RE.exec(param.trim());
        if (!match) {
          valid = false;
          break;
        }
        q = Number(match[1]);
      }
      if (valid && q > 0) weighted.push({ tag, q });
    }
    weighted.sort((a, b) => b.q - a.q);
    const requested: ParsedLocale[] = [];
    for (const { tag } of weighted) {
      if (LOCALE_TOKEN_PATTERN.test(tag)) requested.push(parseLocaleTag(tag));
    }
    if (requested.length > 0) {
      let avail = parsedLocaleCache.get(m);
      if (!avail) {
        avail = m.locales.map(parseLocaleTag);
        parsedLocaleCache.set(m, avail);
      }
      const matched = matchBestLocale(requested, avail);
      if (matched) return withLocale(matched, ['Accept-Language']);
    }
  }
  return withLocale(undefined, ['Accept-Language']);
}

export const normalizeLocaleResolution = (
  result: string | undefined | LocaleResolution,
  m: GTSpliceManifest
): LocaleResolution =>
  result === undefined
    ? {}
    : typeof result === 'string'
      ? withLocale(canonicalLocale(m, result))
      : withLocale(canonicalLocale(m, result.locale), result.vary);

/** Combines resolvers; `vary` lists only the resolvers consulted before a match. */
export function resolveLocaleChain(
  ...resolvers: readonly LocaleResolver[]
): LocaleResolver {
  return (req, m) => {
    const vary: string[] = [];
    const seen = new Set<string>();
    for (const resolver of resolvers) {
      const res = normalizeLocaleResolution(resolver(req, m), m);
      for (const h of res.vary ?? []) {
        const key = h.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          vary.push(h);
        }
      }
      if (res.locale !== undefined) {
        return withLocale(res.locale, vary.length > 0 ? vary : undefined);
      }
    }
    return withLocale(undefined, vary.length > 0 ? vary : undefined);
  };
}

export const createDefaultLocaleResolver = (): LocaleResolver =>
  resolveLocaleChain(fromCookie, fromAcceptLanguage);
