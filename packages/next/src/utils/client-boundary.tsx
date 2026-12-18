'use client';

export { LocaleSelector as Client_LocaleSelector } from 'gt-react';
export { GTSegment as Client_GTSegment } from 'gt-react';

import {
  getBrowserCookieValue,
  setBrowserCookieValue,
} from '@generaltranslation/web/client';
import { getI18nConfig } from '@generaltranslation/react-core/pure';
import type { I18nConfig } from 'gt-i18n/internal';
import {
  GtInternalSnapshotProvider,
  type SharedGTProviderProps,
} from 'gt-react';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect } from 'react';
import type { MiddlewareConfig } from '../middleware-dir/types';
import { initializeGTClient } from '../setup/initGT.client';
import {
  defaultLocaleRoutingEnabledCookieName,
  defaultReferrerLocaleCookieName,
} from './cookies';
import { parseEnvConfig } from './parseEnvConfig';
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

export function Client_GTProvider({
  supportsLocaleRefresh,
  ...props
}: SharedGTProviderProps & {
  supportsLocaleRefresh: boolean;
}) {
  const reload = useAppRouterReload(supportsLocaleRefresh, props.locale);
  return <GtInternalSnapshotProvider {...props} _reload={reload} />;
}

export function useAppRouterReload(
  supportsLocaleRefresh: boolean,
  locale: string
): NonNullable<SharedGTProviderProps['_reload']> {
  const router = useRouter();
  const pathname = usePathname();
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
    ({ locale: target }) => {
      const routing = getBrowserCookieValue(localeRoutingEnabledCookieName);
      if (!pathnameMatchesRegex(pathname, pathRegex) || routing === 'false') {
        refreshServerComponents();
        return;
      }

      const config = getI18nConfig();
      const defaultLocale = config.getDefaultLocale();
      if (
        target !== locale &&
        getBrowserCookieValue(config.getLocaleCookieName()) !== target
      ) {
        const prefix = extractLocale(pathname);
        const pathLocale = prefix && config.determineLocale([prefix]);
        // Without a routing cookie, don't invent routes for an app without middleware.
        const enabled =
          routing === undefined
            ? (parseEnvConfig<MiddlewareConfig>(
                process.env._GENERALTRANSLATION_MIDDLEWARE_CONFIG
              )?.localeRouting ?? pathLocale === locale)
            : routing === 'true';
        if (enabled) {
          const path =
            pathLocale && prefix ? pathname.slice(prefix.length + 1) : pathname;
          const { search, hash } = globalThis.location;
          router.replace(
            `/${encodeURIComponent(target)}${path}${search}${hash}`
          );
          return;
        }
      }
      if (
        routing === 'true' &&
        target === defaultLocale &&
        resolvePathLocale(pathname, config, defaultLocale) !== defaultLocale
      ) {
        reloadBrowserPage();
        return;
      }
      refreshServerComponents();
    },
    [locale, pathname, router, refreshServerComponents, reloadBrowserPage]
  );
  usePathCheck({
    pathname,
    reloadBrowserPage,
    refreshServerComponents,
    locale,
  });
  return syncServerContent;
}

function usePathCheck({
  pathname,
  reloadBrowserPage,
  refreshServerComponents,
  locale,
}: {
  pathname: string;
  reloadBrowserPage: () => void;
  refreshServerComponents: () => void;
  locale: string;
}) {
  useEffect(() => {
    const i18nConfig = getI18nConfig();
    setBrowserCookieValue(referrerLocaleCookieName, locale);

    const locales = i18nConfig.getLocales();
    const defaultLocale = i18nConfig.getDefaultLocale();
    const localeRoutingEnabled =
      getBrowserCookieValue(localeRoutingEnabledCookieName) === 'true';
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
        setBrowserCookieValue(localeRoutingEnabledCookieName, '');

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
