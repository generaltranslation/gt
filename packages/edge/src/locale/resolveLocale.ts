import { LOCALE_TOKEN_PATTERN } from '../core/constants.js';
import type {
  GTSpliceManifest,
  LocaleResolution,
  LocaleResolver,
} from '../core/types.js';

const MAX_ACCEPT_LANGUAGE_ENTRIES = 32;
const QUALITY_PARAMETER = /^q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/i;

function knownLocales(manifest: GTSpliceManifest): readonly string[] {
  return manifest.locales.includes(manifest.defaultLocale)
    ? manifest.locales
    : [manifest.defaultLocale, ...manifest.locales];
}

function canonicalLocale(
  manifest: GTSpliceManifest,
  value: string | null | undefined
): string | undefined {
  if (value === null || value === undefined) return undefined;
  const candidate = value.trim();
  if (!LOCALE_TOKEN_PATTERN.test(candidate)) return undefined;
  const lowered = candidate.toLowerCase();
  return knownLocales(manifest).find(
    (locale) => locale.toLowerCase() === lowered
  );
}

function languageMatch(
  manifest: GTSpliceManifest,
  tag: string
): string | undefined {
  if (!LOCALE_TOKEN_PATTERN.test(tag)) return undefined;
  const language = tag.split('-')[0].toLowerCase();
  return knownLocales(manifest).find(
    (locale) => locale.split('-')[0].toLowerCase() === language
  );
}

function withLocale(
  locale: string | undefined,
  vary?: readonly string[]
): LocaleResolution {
  const resolution: LocaleResolution = {};
  if (locale !== undefined) resolution.locale = locale;
  if (vary !== undefined) resolution.vary = vary;
  return resolution;
}

/** The locale the first segment of `pathname` names. */
export function localeFromPathname(
  pathname: string,
  manifest: GTSpliceManifest
): LocaleResolution {
  const end = pathname.indexOf('/', 1);
  const segment = pathname.slice(1, end === -1 ? undefined : end);
  return withLocale(canonicalLocale(manifest, segment));
}

export function fromPathPrefix(
  request: Request,
  manifest: GTSpliceManifest
): LocaleResolution {
  return localeFromPathname(new URL(request.url).pathname, manifest);
}

function readCookie(header: string | null, name: string): string | undefined {
  if (header === null) return undefined;
  for (const pair of header.split(';')) {
    const separator = pair.indexOf('=');
    if (separator === -1 || pair.slice(0, separator).trim() !== name) continue;
    let value = pair.slice(separator + 1).trim();
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1);
    }
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return undefined;
}

export function isI18nDisabled(
  request: Request,
  manifest: GTSpliceManifest
): boolean {
  return (
    manifest.enableI18nCookieName !== null &&
    readCookie(request.headers.get('cookie'), manifest.enableI18nCookieName) ===
      'false'
  );
}

export function fromCookie(
  request: Request,
  manifest: GTSpliceManifest
): LocaleResolution {
  const value = readCookie(request.headers.get('cookie'), manifest.cookieName);
  return withLocale(canonicalLocale(manifest, value), ['Cookie']);
}

export function fromHeader(
  request: Request,
  manifest: GTSpliceManifest
): LocaleResolution {
  return withLocale(
    canonicalLocale(manifest, request.headers.get(manifest.localeHeader)),
    [manifest.localeHeader]
  );
}

type WeightedTag = { tag: string; quality: number };

function parseAcceptLanguage(header: string): WeightedTag[] {
  const tags: WeightedTag[] = [];
  for (const entry of header.split(',', MAX_ACCEPT_LANGUAGE_ENTRIES)) {
    const [rawTag, ...parameters] = entry.split(';');
    const tag = rawTag.trim();
    if (tag === '' || tag === '*') continue;
    let quality = 1;
    let valid = true;
    for (const parameter of parameters) {
      const match = QUALITY_PARAMETER.exec(parameter.trim());
      if (match === null) {
        valid = false;
        break;
      }
      quality = Number(match[1]);
    }
    if (valid && quality > 0) tags.push({ tag, quality });
  }
  return tags.sort((left, right) => right.quality - left.quality);
}

export function fromAcceptLanguage(
  request: Request,
  manifest: GTSpliceManifest
): LocaleResolution {
  const header = request.headers.get('accept-language');
  if (header !== null) {
    for (const { tag } of parseAcceptLanguage(header)) {
      const locale =
        canonicalLocale(manifest, tag) ?? languageMatch(manifest, tag);
      if (locale !== undefined) return withLocale(locale, ['Accept-Language']);
    }
  }
  return withLocale(undefined, ['Accept-Language']);
}

export function normalizeLocaleResolution(
  result: string | undefined | LocaleResolution
): LocaleResolution {
  if (result === undefined) return {};
  if (typeof result === 'string') return { locale: result };
  return result;
}

/** Combines resolvers; `vary` lists only the resolvers consulted before a match. */
export function resolveLocaleChain(
  ...resolvers: readonly LocaleResolver[]
): LocaleResolver {
  return (request, manifest) => {
    const vary: string[] = [];
    const seen = new Set<string>();
    let locale: string | undefined;
    for (const resolver of resolvers) {
      const resolution = normalizeLocaleResolution(resolver(request, manifest));
      for (const header of resolution.vary ?? []) {
        const key = header.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        vary.push(header);
      }
      locale = canonicalLocale(manifest, resolution.locale);
      if (locale !== undefined) break;
    }
    return withLocale(locale, vary.length > 0 ? vary : undefined);
  };
}

export function createDefaultLocaleResolver(
  manifest: GTSpliceManifest
): LocaleResolver {
  switch (manifest.routing) {
    case 'path':
      return resolveLocaleChain(fromPathPrefix, fromCookie, fromAcceptLanguage);
    case 'cookie':
      return resolveLocaleChain(fromCookie, fromAcceptLanguage);
    case 'header':
      return resolveLocaleChain(fromHeader, fromAcceptLanguage);
    case 'custom':
      return resolveLocaleChain();
  }
}
