import { getI18nConfig } from '@generaltranslation/react-core/pure';
import type { ConfiguredLocale } from 'gt-i18n/internal';

/** Resolve a supported locale from the first pathname segment. */
export function getLocaleFromPath(
  pathname: string,
  basepath = getRouterBasepath()
): ConfiguredLocale | undefined {
  return splitLocaleSegment(splitBasepath(pathname, basepath).pathname).locale;
}

/** Replace the pathname locale, leaving the default locale unprefixed. */
export function getPathnameForLocale(
  pathname: string,
  locale: string,
  basepath = getRouterBasepath()
): string {
  const { basepath: routeBasepath, pathname: routePathname } = splitBasepath(
    pathname,
    basepath
  );
  return `${routeBasepath}${prefixLocaleSegment(
    splitLocaleSegment(routePathname).pathname,
    getI18nConfig().resolveSupportedLocale(locale)
  )}`;
}

/**
 * Remove a supported locale from the first segment of a basepath-free
 * pathname. The rest of the pathname keeps its original encoding.
 */
export function splitLocaleSegment(pathname: string): {
  locale?: ConfiguredLocale;
  pathname: string;
} {
  const match = pathname.match(/^\/([^/]+)(?=\/|$)/);
  if (!match) return { pathname };
  const [prefix, encodedSegment = ''] = match;

  let segment: string;
  try {
    segment = decodeURIComponent(encodedSegment);
  } catch {
    return { pathname };
  }

  const locale = getI18nConfig().determineLocale(segment);
  if (!locale) return { pathname };
  return { locale, pathname: pathname.slice(prefix.length) || '/' };
}

/**
 * Prefix a basepath-free, locale-free pathname with a configured, non-default
 * locale. The pathname is not checked for an existing locale segment, so a
 * route that starts with a locale-shaped segment keeps it.
 */
export function prefixLocaleSegment(
  pathname: string,
  resolvedLocale: ConfiguredLocale
): string {
  if (resolvedLocale === getI18nConfig().getDefaultLocale()) return pathname;

  return `/${encodeURIComponent(resolvedLocale)}${
    pathname === '/' ? '' : pathname
  }`;
}

function getRouterBasepath(): string {
  return process.env.TSS_ROUTER_BASEPATH || '/';
}

// Case-insensitive, as TanStack Router matches its basepath by default. The
// returned basepath keeps the URL's own spelling.
function splitBasepath(
  pathname: string,
  basepath: string
): { basepath: string; pathname: string } {
  const normalizedBasepath = `/${basepath.replace(/^\/+|\/+$/g, '')}`;
  if (normalizedBasepath === '/') return { basepath: '', pathname };
  const lowerPathname = pathname.toLowerCase();
  const lowerBasepath = normalizedBasepath.toLowerCase();
  if (lowerPathname === lowerBasepath)
    return { basepath: pathname, pathname: '/' };
  if (lowerPathname.startsWith(`${lowerBasepath}/`)) {
    return {
      basepath: pathname.slice(0, normalizedBasepath.length),
      pathname: pathname.slice(normalizedBasepath.length),
    };
  }
  return { basepath: '', pathname };
}
