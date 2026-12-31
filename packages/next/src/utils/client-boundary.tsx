'use client';

/**
 * This is a small boundary for RSC consumption of client components
 * Cannot be consumed through gt-react/index.rsc as deciding btwn
 * gt-react/index.server and gt-react/index.client can only happen
 * here. This matters for GTProvider, but not for LocaleSelector.
 * This pattern is just good to follow for carrying over different
 * behaviors between client and server from gt-react.
 */

export { LocaleSelector as Client_LocaleSelector } from 'gt-react';
export { RegionSelector as Client_RegionSelector } from 'gt-react';

import { getCookieValue, getI18nConfig, I18nConfig } from 'gt-i18n/internal';
import { GTProvider, type SharedGTProviderProps } from 'gt-react';
import { usePathname, useRouter } from 'next/navigation';
import { switchLocaleHeader, switchPathHeader } from './headers';
import { useCallback, useEffect, useRef } from 'react';
import { resolveMiddlewareConfig } from '../middleware-dir/resolveMiddlewareConfig';
import { useCookiePolicy } from '../provider/GTCookies';
import { initializeGTClient } from '../setup/initGT.client';
import {
  defaultLocaleRoutingEnabledCookieName,
  defaultReferrerLocaleCookieName,
} from './cookies';
import { compilePathRegex, pathnameMatchesRegex } from './pathRegex';

// withGTConfig exposes this build-time value to both middleware and client code.
const pathRegex = compilePathRegex(process.env._GENERALTRANSLATION_PATH_REGEX);

/**
 * Only need to initalize client. We know server was already
 * inialaized by index.rsc.ts. We do not know yet if client
 * has been initialized by index.client.ts.
 */
if (typeof window !== 'undefined') {
  initializeGTClient();
}

/**
 * Small wrapper to embed nextjs app router behavior
 */
export function Client_GTProvider({
  supportsLocaleRefresh,
  ...props
}: SharedGTProviderProps & {
  supportsLocaleRefresh: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const cookiePolicy = useCookiePolicy();
  const allowCookies = cookiePolicy ?? true;
  const switchRequest = useRef(0);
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
      const request = ++switchRequest.current;
      const routing = allowCookies
        ? getCookieValue(document.cookie, defaultLocaleRoutingEnabledCookieName)
        : undefined;
      // An opted-in browser can save a locale before middleware starts accepting cookies.
      if (
        cookiePolicy !== undefined &&
        routing !== 'true' &&
        routing !== 'false'
      ) {
        const { href } = globalThis.location;
        if (
          locale === props.locale ||
          !pathnameMatchesRegex(pathname, pathRegex)
        ) {
          refreshServerComponents();
          return;
        }
        void getSwitchPath(href, locale).then((path) => {
          if (
            request !== switchRequest.current ||
            href !== globalThis.location.href
          )
            return;
          if (!path) {
            refreshServerComponents();
            return;
          }
          const url = new URL(href);
          url.pathname = path;
          globalThis.location.replace(url.href);
        });
        return;
      }
      const i18nConfig = getI18nConfig();
      const localeRoutingEnabled = routing === 'true';
      const defaultLocale = i18nConfig.getDefaultLocale();
      const locales = i18nConfig.getLocales();
      const currentPathname = globalThis.location.pathname;
      const localeRoutingApplies =
        localeRoutingEnabled &&
        pathnameMatchesRegex(currentPathname, pathRegex);
      if (localeRoutingApplies && locale === defaultLocale) {
        const currentPathLocale = resolvePathLocale(
          currentPathname,
          i18nConfig,
          defaultLocale,
          locales
        );
        if (currentPathLocale !== defaultLocale) {
          reloadBrowserPage();
          return;
        }
      }

      refreshServerComponents();
    },
    [
      allowCookies,
      cookiePolicy,
      pathname,
      props.locale,
      refreshServerComponents,
      reloadBrowserPage,
    ]
  );
  usePathCheck({
    pathname,
    allowCookies,
    reloadBrowserPage,
    refreshServerComponents,
    locale: props.locale,
  });
  return (
    <GTProvider
      {...props}
      _cookiesEnabled={cookiePolicy}
      _reload={syncServerContent}
    />
  );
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

/**
 * Synchronizes server content if the URL locale does not match the selected
 * locale.
 * TODO: optimize this hook
 */
function usePathCheck({
  pathname,
  allowCookies,
  reloadBrowserPage,
  refreshServerComponents,
  locale,
  referrerLocaleCookieName = defaultReferrerLocaleCookieName,
  localeRoutingEnabledCookieName = defaultLocaleRoutingEnabledCookieName,
}: {
  pathname: string;
  allowCookies: boolean;
  reloadBrowserPage: () => void;
  refreshServerComponents: () => void;
  locale: string;
  referrerLocaleCookieName?: string;
  localeRoutingEnabledCookieName?: string;
}) {
  const previousPath = useRef(pathname);
  useEffect(() => {
    const navigated = previousPath.current !== pathname;
    previousPath.current = pathname;
    // A soft navigation can keep the old layout. Without a routing cookie, refresh at most once per path change.
    if (!allowCookies && !navigated) return;
    const i18nConfig = getI18nConfig();
    if (allowCookies) {
      document.cookie = `${referrerLocaleCookieName}=${locale};path=/`;
    }

    // Synchronize server content if the pathname changes
    const locales = i18nConfig.getLocales();
    const defaultLocale = i18nConfig.getDefaultLocale();
    const localeRoutingEnabled = allowCookies
      ? getCookieValue(document.cookie, localeRoutingEnabledCookieName) ===
        'true'
      : resolveMiddlewareConfig().localeRouting;
    if (localeRoutingEnabled && pathnameMatchesRegex(pathname, pathRegex)) {
      // Extract locale from pathname
      const currentPathLocale = resolvePathLocale(
        pathname,
        i18nConfig,
        defaultLocale,
        locales
      );

      // Both values are resolved to configured identities before comparison.
      if (
        currentPathLocale &&
        locales.includes(currentPathLocale) &&
        currentPathLocale !== locale
      ) {
        if (!allowCookies) {
          refreshServerComponents();
          return;
        }
        // Without middleware, a stale routing cookie would cause a reload loop.
        document.cookie = `${localeRoutingEnabledCookieName}=;path=/`;

        if (locale === defaultLocale) {
          // A browser navigation follows the middleware redirect that removes
          // the default locale prefix. Next.js router.refresh() does not.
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
    referrerLocaleCookieName,
    localeRoutingEnabledCookieName,
    reloadBrowserPage,
    refreshServerComponents,
  ]);
}

function resolvePathLocale(
  pathname: string,
  i18nConfig: I18nConfig,
  defaultLocale: string,
  locales: string[]
): string {
  const extractedLocale = extractLocale(pathname);
  if (!extractedLocale) {
    return defaultLocale;
  }

  return (
    i18nConfig.determineLocale([extractedLocale], locales) ?? defaultLocale
  );
}

function extractLocale(pathname: string): string | null {
  return pathname.match(/^\/([^/]+)(?:\/|$)/)?.[1] ?? null;
}
