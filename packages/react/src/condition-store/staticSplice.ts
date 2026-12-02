export type StaticSpliceDocumentConfig = {
  emit: 'static';
  locale: string;
  defaultLocale: string;
  locales: readonly string[];
};

export type RuntimeSpliceDocumentConfig = {
  emit: 'runtime';
  defaultLocale: string;
};

export type SpliceDocumentConfig =
  | StaticSpliceDocumentConfig
  | RuntimeSpliceDocumentConfig;

const GLOBAL_KEY = '__GT_SPLICE__';
const SAVED_LOCALE_KEY = 'gt:pre-disable-locale';

export function getSpliceDocumentConfig(): SpliceDocumentConfig | undefined {
  if (typeof window === 'undefined') return undefined;
  const raw = (window as unknown as Record<string, unknown>)[GLOBAL_KEY];
  if (!raw || typeof raw !== 'object') return undefined;
  const { emit, locale, defaultLocale, locales } = raw as Record<
    string,
    unknown
  >;
  if (typeof defaultLocale !== 'string') return undefined;
  if (
    emit === 'static' &&
    typeof locale === 'string' &&
    Array.isArray(locales)
  ) {
    return { emit: 'static', locale, defaultLocale, locales };
  }
  if (emit === 'runtime') {
    return { emit: 'runtime', defaultLocale };
  }
  return undefined;
}

export function getStaticSpliceConfig():
  | StaticSpliceDocumentConfig
  | undefined {
  const config = getSpliceDocumentConfig();
  return config?.emit === 'static' ? config : undefined;
}

export function savePreDisableLocale(locale: string): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(SAVED_LOCALE_KEY, locale);
    }
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

export function consumePreDisableLocale(): string | undefined {
  try {
    if (typeof sessionStorage === 'undefined') return undefined;
    const saved = sessionStorage.getItem(SAVED_LOCALE_KEY) ?? undefined;
    if (saved !== undefined) sessionStorage.removeItem(SAVED_LOCALE_KEY);
    return saved;
  } catch {
    return undefined;
  }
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
