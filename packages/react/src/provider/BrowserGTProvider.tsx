import {
  I18nStore,
  InternalGTProvider,
} from '@generaltranslation/react-core/components';
import {
  defaultResetLocaleCookieName,
  getI18nConfig,
} from '@generaltranslation/react-core/pure';
import { useCallback, useInsertionEffect, useMemo, useRef } from 'react';
import type { SharedGTProviderProps } from './GTProviderProps';
import { setCookieValue } from '../condition-store/cookies';

type Conditions = Parameters<NonNullable<SharedGTProviderProps['_reload']>>[0];

/** Client-side provider for server-rendered applications. */
export function BrowserGTProvider(props: SharedGTProviderProps) {
  const i18nConfig = getI18nConfig();
  const cookiesEnabled = props._cookiesEnabled ?? true;
  const { locale, region } = props;
  const enableI18n = props.enableI18n ?? true;
  // Keep the cookie policy and routing callback together, even for setters retained across revocation.
  const active = useRef<
    | { cookiesEnabled: boolean; reload: SharedGTProviderProps['_reload'] }
    | undefined
  >({ cookiesEnabled, reload: props._reload });
  useInsertionEffect(() => {
    active.current = { cookiesEnabled, reload: props._reload };
    if (props._cookiesEnabled === undefined) return;
    return () => {
      active.current = undefined;
    };
  }, [cookiesEnabled, props._cookiesEnabled, props._reload]);
  const reload = useCallback((next: Conditions) => {
    if (active.current?.reload) active.current.reload(next);
    else if (typeof window !== 'undefined') window.location.reload();
  }, []);
  const setLocale = useCallback(
    (nextLocale: string) => {
      const resolvedLocale = i18nConfig.resolveSupportedLocale(nextLocale);
      if (!active.current) return;
      if (active.current.cookiesEnabled) {
        setCookieValue({
          cookieName: i18nConfig.getLocaleCookieName(),
          value: resolvedLocale,
        });
        setCookieValue({
          cookieName: defaultResetLocaleCookieName,
          value: 'true',
        });
      }
      reload({ locale: resolvedLocale, region, enableI18n });
    },
    [i18nConfig, region, enableI18n, reload]
  );
  const setRegion = useCallback(
    (nextRegion: string | undefined) => {
      if (!active.current?.cookiesEnabled) return;
      setCookieValue({
        cookieName: i18nConfig.getRegionCookieName(),
        value: nextRegion ?? '',
      });
      reload({ locale, region: nextRegion, enableI18n });
    },
    [i18nConfig, locale, enableI18n, reload]
  );
  const setEnableI18n = useCallback(
    (nextEnableI18n: boolean) => {
      if (!active.current?.cookiesEnabled) return;
      setCookieValue({
        cookieName: i18nConfig.getEnableI18nCookieName(),
        value: nextEnableI18n ? 'true' : 'false',
      });
      reload({ locale, region, enableI18n: nextEnableI18n });
    },
    [i18nConfig, locale, region, reload]
  );

  // Persist the snapshot before a child's layout effect can select a different locale on opt-in.
  useInsertionEffect(() => {
    if (!cookiesEnabled) return;
    setCookieValue({
      cookieName: i18nConfig.getLocaleCookieName(),
      value: locale,
    });
    if (region !== undefined) {
      setCookieValue({
        cookieName: i18nConfig.getRegionCookieName(),
        value: region,
      });
    }
    setCookieValue({
      cookieName: i18nConfig.getEnableI18nCookieName(),
      value: enableI18n ? 'true' : 'false',
    });
  }, [
    cookiesEnabled,
    i18nConfig,
    locale,
    region,
    enableI18n,
    props.translations,
  ]);

  const snapshotOnly =
    props._snapshotOnly &&
    (process.env.NODE_ENV === 'production' ||
      !i18nConfig.isDevHotReloadEnabled());
  const i18nStore = useMemo(
    () => new I18nStore(snapshotOnly ? 'snapshot' : 'cache'),
    [snapshotOnly]
  );

  return (
    <InternalGTProvider
      {...props}
      locale={locale}
      region={region}
      enableI18n={enableI18n}
      setLocale={setLocale}
      setRegion={setRegion}
      setEnableI18n={setEnableI18n}
      i18nStore={i18nStore}
    />
  );
}
