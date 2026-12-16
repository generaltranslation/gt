'use client';

export { LocaleSelector as Client_LocaleSelector } from 'gt-react';
import type { CompactTranslations } from '../provider/encodeTranslations';
import { decodeTranslations } from '../provider/decodeTranslations';

import { getCookieValue } from 'gt-i18n/internal/cookies';
import { getI18nConfig, I18nConfig } from 'gt-i18n/internal';
import {
  GTSegment,
  type GTSegmentProps,
  GtInternalSnapshotProvider,
  type SharedGTProviderProps,
} from 'gt-react';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo } from 'react';
import { initializeGTClient } from '../setup/initGT.client';
import {
  defaultLocaleRoutingEnabledCookieName,
  defaultReferrerLocaleCookieName,
} from './cookies';
import { compilePathRegex, pathnameMatchesRegex } from './pathRegex';

const pathRegex = compilePathRegex(process.env._GENERALTRANSLATION_PATH_REGEX);
const localeRoutingEnabledCookieName =
  process.env._GENERALTRANSLATION_LOCALE_ROUTING_ENABLED_COOKIE_NAME ||
  defaultLocaleRoutingEnabledCookieName;
const referrerLocaleCookieName =
  process.env._GENERALTRANSLATION_REFERRER_LOCALE_COOKIE_NAME ||
  defaultReferrerLocaleCookieName;

// An RSC-only app may never import the browser entry that initializes GT.
if (typeof window !== 'undefined') {
  initializeGTClient();
}

export type InlineProps<P extends { translations: unknown }> = Omit<
  P,
  'translations'
> & {
  translations: P['translations'] | CompactTranslations;
};

export function Client_GTSegment({
  translations,
  ...props
}: InlineProps<GTSegmentProps>) {
  const table = useMemo(() => {
    if (
      process.env._GENERALTRANSLATION_COMPACT_INLINE === 'true' &&
      Array.isArray(translations)
    ) {
      return decodeTranslations(translations);
    }
    return translations as GTSegmentProps['translations'];
  }, [translations]);
  return <GTSegment {...props} translations={table} />;
}

export function useInlineSnapshot(
  locale: string,
  translations: InlineProps<SharedGTProviderProps>['translations']
) {
  return useMemo(() => {
    if (
      process.env._GENERALTRANSLATION_COMPACT_INLINE === 'true' &&
      Array.isArray(translations)
    ) {
      return { [locale]: decodeTranslations(translations) };
    }
    return translations as SharedGTProviderProps['translations'];
  }, [locale, translations]);
}

export function Client_GTProvider({
  supportsLocaleRefresh,
  translations,
  ...props
}: InlineProps<SharedGTProviderProps> & {
  supportsLocaleRefresh: boolean;
}) {
  const reload = useAppRouterReload(supportsLocaleRefresh, props.locale);
  return (
    <GtInternalSnapshotProvider
      {...props}
      translations={useInlineSnapshot(props.locale, translations)}
      _reload={reload}
    />
  );
}

export function useAppRouterReload(
  supportsLocaleRefresh: boolean,
  locale: string
): NonNullable<SharedGTProviderProps['_reload']> {
  const router = useRouter();
  const refreshServerComponents = useCallback(() => {
    // Older Next versions can retain a stale layout/provider after a redirect.
    if (!supportsLocaleRefresh) {
      globalThis.location.reload();
      return;
    }
    router.refresh();
  }, [router, supportsLocaleRefresh]);
  const reloadBrowserPage = useCallback(() => {
    globalThis.location.reload();
  }, []);
  const syncServerContent = useCallback<
    NonNullable<SharedGTProviderProps['_reload']>
  >(
    ({ locale }) => {
      const i18nConfig = getI18nConfig();
      const localeRoutingEnabled =
        getCookieValue(document.cookie, localeRoutingEnabledCookieName) ===
        'true';
      const defaultLocale = i18nConfig.getDefaultLocale();
      const currentPathname = globalThis.location.pathname;
      const localeRoutingApplies =
        localeRoutingEnabled &&
        pathnameMatchesRegex(currentPathname, pathRegex);
      if (localeRoutingApplies && locale === defaultLocale) {
        const currentPathLocale = resolvePathLocale(
          currentPathname,
          i18nConfig,
          defaultLocale
        );
        if (currentPathLocale !== defaultLocale) {
          reloadBrowserPage();
          return;
        }
      }

      refreshServerComponents();
    },
    [refreshServerComponents, reloadBrowserPage]
  );
  usePathCheck({
    reloadBrowserPage,
    refreshServerComponents,
    locale,
  });
  return syncServerContent;
}

function usePathCheck({
  reloadBrowserPage,
  refreshServerComponents,
  locale,
}: {
  reloadBrowserPage: () => void;
  refreshServerComponents: () => void;
  locale: string;
}) {
  const pathname = usePathname();

  useEffect(() => {
    const i18nConfig = getI18nConfig();
    document.cookie = `${referrerLocaleCookieName}=${locale};path=/`;

    const locales = i18nConfig.getLocales();
    const defaultLocale = i18nConfig.getDefaultLocale();
    const localeRoutingEnabled =
      getCookieValue(document.cookie, localeRoutingEnabledCookieName) ===
      'true';
    if (localeRoutingEnabled && pathnameMatchesRegex(pathname, pathRegex)) {
      const currentPathLocale = resolvePathLocale(
        pathname,
        i18nConfig,
        defaultLocale
      );

      if (
        currentPathLocale &&
        locales.includes(currentPathLocale) &&
        currentPathLocale !== locale
      ) {
        // Without middleware, a stale routing cookie would cause a reload loop.
        document.cookie = `${localeRoutingEnabledCookieName}=;path=/`;

        if (locale === defaultLocale) {
          // router.refresh() won't follow the redirect that removes the default locale prefix.
          reloadBrowserPage();
        } else {
          refreshServerComponents();
        }
      }
    }
  }, [pathname, locale, reloadBrowserPage, refreshServerComponents]);
}

function resolvePathLocale(
  pathname: string,
  i18nConfig: I18nConfig,
  defaultLocale: string
): string {
  const extractedLocale = extractLocale(pathname);
  if (!extractedLocale) {
    return defaultLocale;
  }

  return i18nConfig.determineLocale([extractedLocale]) ?? defaultLocale;
}

function extractLocale(pathname: string): string | null {
  return pathname.match(/^\/([^/]+)(?:\/|$)/)?.[1] ?? null;
}
