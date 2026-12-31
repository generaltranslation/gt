import {
  I18nStore,
  InternalGTProvider,
} from '@generaltranslation/react-core/components';
import {
  defaultResetLocaleCookieName,
  getI18nConfig,
} from '@generaltranslation/react-core/pure';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import type { SharedGTProviderProps } from './GTProviderProps';
import { setCookieValue } from '../condition-store/cookies';

type Conditions = Parameters<NonNullable<SharedGTProviderProps['_reload']>>[0];

/** Client-side provider for server-rendered applications. */
export function BrowserGTProvider(props: SharedGTProviderProps) {
  const i18nConfig = getI18nConfig();
  const cookiesEnabled = props._cookiesEnabled ?? true;
  // A consumer can retain a setter, including its routing callback, across revocation.
  const activePolicy = useRef<boolean | undefined>(cookiesEnabled);
  useLayoutEffect(() => {
    activePolicy.current = cookiesEnabled;
    return () => {
      activePolicy.current = undefined;
    };
  }, [cookiesEnabled]);
  const { locale, region } = props;
  const enableI18n = props.enableI18n ?? true;
  const reload = useCallback(
    (next: Conditions) => {
      if (props._reload) props._reload(next);
      else if (typeof window !== 'undefined') window.location.reload();
    },
    [props._reload]
  );
  const setLocale = useCallback(
    (nextLocale: string) => {
      const resolvedLocale = i18nConfig.resolveSupportedLocale(nextLocale);
      if (activePolicy.current !== cookiesEnabled) return;
      if (cookiesEnabled) {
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
    [cookiesEnabled, i18nConfig, region, enableI18n, reload]
  );
  const setRegion = useCallback(
    (nextRegion: string | undefined) => {
      if (!cookiesEnabled || !activePolicy.current) return;
      setCookieValue({
        cookieName: i18nConfig.getRegionCookieName(),
        value: nextRegion ?? '',
      });
      reload({ locale, region: nextRegion, enableI18n });
    },
    [cookiesEnabled, i18nConfig, locale, enableI18n, reload]
  );
  const setEnableI18n = useCallback(
    (nextEnableI18n: boolean) => {
      if (!cookiesEnabled || !activePolicy.current) return;
      setCookieValue({
        cookieName: i18nConfig.getEnableI18nCookieName(),
        value: nextEnableI18n ? 'true' : 'false',
      });
      reload({ locale, region, enableI18n: nextEnableI18n });
    },
    [cookiesEnabled, i18nConfig, locale, region, reload]
  );

  useEffect(() => {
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
