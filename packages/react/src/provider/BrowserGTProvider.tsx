import {
  I18nStore,
  getI18nConfig,
  updateGlobalTranslationsSnapshot,
} from '@generaltranslation/react-core/pure';
import {
  InternalGTProvider,
  useProvidedConditionStore,
} from '@generaltranslation/react-core/components';
import type { ConfiguredLocale } from 'gt-i18n/internal';
import { defaultResetLocaleCookieName } from '@generaltranslation/web/cookies';
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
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
  const { locale } = props;
  const syncConditions = props._syncConditions ?? true;
  const reload = useCallback(
    (next: Conditions) => {
      if (props._reload) props._reload(next);
      else if (typeof window !== 'undefined') window.location.reload();
    },
    [props._reload]
  );
  const writeLocale = useCallback(
    (resolvedLocale: ConfiguredLocale) => {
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
      reload({ locale: resolvedLocale });
    },
    [cookiesEnabled, i18nConfig, reload]
  );
  const setLocale = useCallback(
    (nextLocale: string) =>
      writeLocale(i18nConfig.resolveSupportedLocale(nextLocale)),
    [i18nConfig, writeLocale]
  );

  useProvidedConditionStore({ locale, setLocale: writeLocale }, syncConditions);

  useEffect(() => {
    if (!syncConditions || !cookiesEnabled) return;
    setCookieValue({
      cookieName: i18nConfig.getLocaleCookieName(),
      value: locale,
    });
  }, [cookiesEnabled, i18nConfig, locale, props.translations, syncConditions]);

  // A child's effect can ask for the page's translations before the provider's passive effects run.
  useLayoutEffect(() => {
    if (process.env.NODE_ENV === 'production' && syncConditions) {
      updateGlobalTranslationsSnapshot(props.translations);
    }
  }, [props.translations, syncConditions]);

  // Turbopack keeps the shared import if the constructor is in a helper outside the production guard.
  const i18nStoreRef = useRef<I18nStore | undefined>(undefined);
  if (process.env.NODE_ENV !== 'production' && !i18nStoreRef.current) {
    i18nStoreRef.current = new I18nStore();
  }
  const i18nStore = i18nStoreRef.current;

  return (
    <InternalGTProvider
      {...props}
      locale={locale}
      setLocale={setLocale}
      i18nStore={i18nStore}
    />
  );
}
