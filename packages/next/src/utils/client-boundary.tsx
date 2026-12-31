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
import { useCallback, useEffect, useRef } from 'react';
import { resolveMiddlewareConfig } from '../middleware-dir/resolveMiddlewareConfig';
import { useCookiePolicy } from '../provider/GTCookies';
import { initializeGTClient } from '../setup/initGT.client';
import {
  defaultLocaleRoutingEnabledCookieName,
  defaultReferrerLocaleCookieName,
} from './cookies';
import { switchLocaleHeader, switchPathHeader } from './headers';
import { compilePathRegex, pathnameMatchesRegex } from './pathRegex';

const pathRegex = compilePathRegex(process.env._GENERALTRANSLATION_PATH_REGEX);
let configuredLocaleRouting: boolean | undefined;
const localeRoutingEnabledCookieName =
  process.env._GENERALTRANSLATION_LOCALE_ROUTING_ENABLED_COOKIE_NAME ||
  defaultLocaleRoutingEnabledCookieName;
const referrerLocaleCookieName =
  process.env._GENERALTRANSLATION_REFERRER_LOCALE_COOKIE_NAME ||
  defaultReferrerLocaleCookieName;

function isLocaleRoutingConfigured() {
  configuredLocaleRouting ??= resolveMiddlewareConfig().localeRouting;
  return configuredLocaleRouting;
}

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
  const browserProps = useAppRouterProps(supportsLocaleRefresh, props.locale);
  return <GtInternalSnapshotProvider {...props} {...browserProps} />;
}

export function useAppRouterProps(
  supportsLocaleRefresh: boolean,
  locale: string
) {
  const cookiePolicy = useCookiePolicy();
  const allowCookies = cookiePolicy ?? true;
  const router = useRouter();
  const switchRequest = useRef(0);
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
      const request = ++switchRequest.current;
      const routing =
        cookiePolicy === false
          ? undefined
          : getBrowserCookieValue(localeRoutingEnabledCookieName);
      if (
        !pathnameMatchesRegex(pathname, pathRegex) ||
        (cookiePolicy === undefined && routing === 'false')
      ) {
        refreshServerComponents();
        return;
      }
      const config = getI18nConfig();
      const defaultLocale = config.getDefaultLocale();
      const saved =
        target === locale ||
        (cookiePolicy !== false &&
          getBrowserCookieValue(config.getLocaleCookieName()) === target);
      // A document reload follows the redirect that strips the default prefix and preserves the fragment.
      const refresh =
        saved &&
        routing === 'true' &&
        target === defaultLocale &&
        (resolvePathLocale(pathname, config) ?? defaultLocale) !== defaultLocale
          ? reloadBrowserPage
          : refreshServerComponents;
      // A saved routing flag can outlive middleware's permission to use cookies.
      if (target !== locale && (cookiePolicy !== undefined || !saved)) {
        if (!isLocaleRoutingConfigured()) {
          refreshServerComponents();
          return;
        }
        const { href } = globalThis.location;
        void getSwitchPath(href, target).then((path) => {
          if (
            request !== switchRequest.current ||
            href !== globalThis.location.href
          )
            return;
          if (!path) {
            refresh();
            return;
          }
          // A soft navigation can reuse the layout containing the old locale provider.
          const url = new URL(href);
          url.pathname = path;
          globalThis.location.replace(url.href);
        });
        return;
      }
      refresh();
    },
    [cookiePolicy, locale, pathname, refreshServerComponents, reloadBrowserPage]
  );
  usePathCheck({
    allowCookies,
    pathname,
    reloadBrowserPage,
    refreshServerComponents,
    locale,
  });
  return { _reload: syncServerContent, _cookiesEnabled: cookiePolicy };
}

async function getSwitchPath(href: string, locale: string) {
  try {
    const response = await fetch(href, {
      method: 'HEAD',
      headers: { [switchLocaleHeader]: locale },
      cache: 'no-store',
      redirect: 'manual',
    });
    if (response.status === 204) return response.headers.get(switchPathHeader);
  } catch {
    // Without a middleware response, fall back to the app's normal refresh.
  }
}

function usePathCheck({
  allowCookies,
  pathname,
  reloadBrowserPage,
  refreshServerComponents,
  locale,
}: {
  pathname: string;
  allowCookies: boolean;
  reloadBrowserPage: () => void;
  refreshServerComponents: () => void;
  locale: string;
}) {
  const previousPath = useRef(pathname);
  useEffect(() => {
    const previous = previousPath.current;
    previousPath.current = pathname;
    const matches = pathnameMatchesRegex(pathname, pathRegex);
    if (!allowCookies) {
      if (previous === pathname || !isLocaleRoutingConfigured()) return;
      // Only the server can determine the new locale when leaving a routed path.
      if (!matches) {
        if (pathnameMatchesRegex(previous, pathRegex))
          refreshServerComponents();
        return;
      }
    }
    const i18nConfig = getI18nConfig();
    if (allowCookies) {
      setBrowserCookieValue(referrerLocaleCookieName, locale);
    }

    const locales = i18nConfig.getLocales();
    const defaultLocale = i18nConfig.getDefaultLocale();
    const localeRoutingEnabled =
      !allowCookies ||
      getBrowserCookieValue(localeRoutingEnabledCookieName) === 'true';
    if (localeRoutingEnabled && matches) {
      const prefix = resolvePathLocale(pathname, i18nConfig);
      const currentPathLocale = prefix ?? defaultLocale;

      if (
        currentPathLocale &&
        locales.includes(currentPathLocale) &&
        currentPathLocale !== locale
      ) {
        if (!allowCookies) {
          // Two unprefixed paths can both use a non-default locale negotiated from the browser.
          if (
            !pathnameMatchesRegex(previous, pathRegex) ||
            resolvePathLocale(previous, i18nConfig) !== prefix
          ) {
            refreshServerComponents();
          }
          return;
        }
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
  }, [
    allowCookies,
    pathname,
    locale,
    reloadBrowserPage,
    refreshServerComponents,
  ]);
}

function resolvePathLocale(
  pathname: string,
  i18nConfig: I18nConfig
): string | undefined {
  const extractedLocale = extractLocale(pathname);
  return extractedLocale
    ? i18nConfig.determineLocale([extractedLocale])
    : undefined;
}

function extractLocale(pathname: string): string | null {
  return pathname.match(/^\/([^/]+)(?:\/|$)/)?.[1] ?? null;
}
