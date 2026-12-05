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

import { getCookieValue } from 'gt-i18n/internal/cookies';
import { getI18nConfig, I18nConfig } from 'gt-i18n/internal';
import { GTProvider, type SharedGTProviderProps } from 'gt-react';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect } from 'react';
import { initializeGTClient } from '../setup/initGT.client';
import {
  defaultLocaleRoutingEnabledCookieName,
  defaultReferrerLocaleCookieName,
} from './cookies';
import { compilePathRegex, pathnameMatchesRegex } from './pathRegex';
import {
  hasTranslationsInHtml,
  LoadDocument,
  TranslationsScript,
  useTranslationsInHtml,
  type TranslationsInHtml,
} from './translationsInHtml';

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
}: ClientGTProviderProps<SharedGTProviderProps>) {
  const reload = useAppRouterReload(
    supportsLocaleRefresh,
    props.locale,
    props.translations === undefined
  );
  if (props.translations === undefined) {
    return <GTProviderWithTranslationsInHtml {...props} _reload={reload} />;
  }
  return <GTProvider {...props} _reload={reload} />;
}

/** The RSC provider leaves out `translations` when it writes them into the HTML. */
export type ClientGTProviderProps<Props extends SharedGTProviderProps> =
  | (Props & { supportsLocaleRefresh: boolean })
  | (Omit<Props, 'translations'> & {
      supportsLocaleRefresh: boolean;
      translations?: undefined;
    });

function GTProviderWithTranslationsInHtml(
  props: Omit<SharedGTProviderProps, 'translations'>
) {
  const render = ({ translations, json }: TranslationsInHtml) => (
    <>
      <GTProvider {...props} translations={translations} />
      <TranslationsScript locale={props.locale} json={json} />
    </>
  );
  const inHtml = useTranslationsInHtml(props.locale, props);
  if (inHtml === undefined) {
    return <LoadDocument locale={props.locale}>{render}</LoadDocument>;
  }
  return render(inHtml);
}

/**
 * The App Router's GTProvider `_reload`: refreshes server components, or
 * reloads the page when the URL's locale must change.
 */
export function useAppRouterReload(
  supportsLocaleRefresh: boolean,
  locale: string,
  translationsInHtml: boolean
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
      // Only a new document brings translations that this one does not have.
      if (translationsInHtml && !hasTranslationsInHtml(locale)) {
        reloadBrowserPage();
        return;
      }
      const i18nConfig = getI18nConfig();
      const localeRoutingEnabled =
        getCookieValue(
          document.cookie,
          defaultLocaleRoutingEnabledCookieName
        ) === 'true';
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
    [refreshServerComponents, reloadBrowserPage, translationsInHtml]
  );
  usePathCheck({
    reloadBrowserPage,
    refreshServerComponents,
    locale,
  });
  return syncServerContent;
}

/**
 * Synchronizes server content if the URL locale does not match the selected
 * locale.
 * TODO: optimize this hook
 */
function usePathCheck({
  reloadBrowserPage,
  refreshServerComponents,
  locale,
  referrerLocaleCookieName = defaultReferrerLocaleCookieName,
  localeRoutingEnabledCookieName = defaultLocaleRoutingEnabledCookieName,
}: {
  reloadBrowserPage: () => void;
  refreshServerComponents: () => void;
  locale: string;
  referrerLocaleCookieName?: string;
  localeRoutingEnabledCookieName?: string;
}) {
  const pathname = usePathname();

  useEffect(() => {
    // Track the referrer locale for middleware
    const i18nConfig = getI18nConfig();
    document.cookie = `${referrerLocaleCookieName}=${locale};path=/`;

    // Synchronize server content if the pathname changes
    const locales = i18nConfig.getLocales();
    const defaultLocale = i18nConfig.getDefaultLocale();
    const localeRoutingEnabled =
      getCookieValue(document.cookie, localeRoutingEnabledCookieName) ===
      'true';
    if (localeRoutingEnabled && pathnameMatchesRegex(pathname, pathRegex)) {
      // Extract locale from pathname
      const currentPathLocale = resolvePathLocale(
        pathname,
        i18nConfig,
        defaultLocale
      );

      // Both values are resolved to configured identities before comparison.
      if (
        currentPathLocale &&
        locales.includes(currentPathLocale) &&
        currentPathLocale !== locale
      ) {
        // clear cookie (avoids infinite loop when there is no middleware)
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
