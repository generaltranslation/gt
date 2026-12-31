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
import {
  useCallback,
  useInsertionEffect,
  useLayoutEffect,
  useRef,
} from 'react';
import type { SharedGTProviderProps } from './GTProviderProps';
import { setCookieValue } from '../condition-store/cookies';

type Conditions = Parameters<NonNullable<SharedGTProviderProps['_reload']>>[0];

/** Client-side provider for server-rendered applications. */
export function BrowserGTProvider(props: SharedGTProviderProps) {
  const i18nConfig = getI18nConfig();
  const cookiesEnabled = props._cookiesEnabled ?? true;
  const { locale } = props;
  const syncConditions = props._syncConditions ?? true;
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
  const writeLocale = useCallback(
    (resolvedLocale: ConfiguredLocale) => {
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
      reload({ locale: resolvedLocale });
    },
    [i18nConfig, reload]
  );
  const setLocale = useCallback(
    (nextLocale: string) =>
      writeLocale(i18nConfig.resolveSupportedLocale(nextLocale)),
    [i18nConfig, writeLocale]
  );

  useProvidedConditionStore({ locale, setLocale: writeLocale }, syncConditions);

  // Persist the snapshot before a child's layout effect can select a different locale on opt-in.
  useInsertionEffect(() => {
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
