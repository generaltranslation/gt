export type StaticSpliceDocumentConfig = {
  locale: string;
  defaultLocale: string;
  locales: readonly string[];
};

const GLOBAL_KEY = '__GT_STATIC__';

export function getStaticSpliceConfig():
  | StaticSpliceDocumentConfig
  | undefined {
  if (typeof window === 'undefined') return undefined;
  const raw = (window as unknown as Record<string, unknown>)[GLOBAL_KEY];
  if (!raw || typeof raw !== 'object') return undefined;
  const { locale, defaultLocale, locales } = raw as Record<string, unknown>;
  if (
    typeof locale !== 'string' ||
    typeof defaultLocale !== 'string' ||
    !Array.isArray(locales)
  ) {
    return undefined;
  }
  return { locale, defaultLocale, locales };
}

export function resolveStaticSpliceUrl(
  config: StaticSpliceDocumentConfig,
  nextLocale: string,
  enableI18n: boolean,
  location: Pick<Location, 'pathname' | 'search' | 'hash'>
): string {
  const targetLocale = enableI18n ? nextLocale : config.defaultLocale;
  let pathname = location.pathname;
  if (config.locale !== config.defaultLocale) {
    const prefix = `/${config.locale}`;
    if (pathname === prefix) {
      pathname = '/';
    } else if (pathname.startsWith(`${prefix}/`)) {
      pathname = pathname.slice(prefix.length);
    }
  }
  if (!pathname.startsWith('/')) {
    pathname = `/${pathname}`;
  }
  const nextPath =
    targetLocale === config.defaultLocale
      ? pathname
      : `/${targetLocale}${pathname}`;
  return `${nextPath}${location.search}${location.hash}`;
}
