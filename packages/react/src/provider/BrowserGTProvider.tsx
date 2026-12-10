import {
  I18nStore,
  PartialI18nStore,
  getI18nConfig,
} from '@generaltranslation/react-core/pure';
import {
  InternalGTProvider,
  useProvidedConditionStore,
} from '@generaltranslation/react-core/components';
import type { ConfiguredLocale } from 'gt-i18n/internal';
import { defaultResetLocaleCookieName } from 'gt-i18n/internal/cookies';
import { useCallback, useEffect, useRef } from 'react';
import type { SharedGTProviderProps } from './GTProviderProps';
import { setCookieValue } from '../condition-store/cookies';

type Conditions = Parameters<NonNullable<SharedGTProviderProps['_reload']>>[0];

/** Client-side provider for server-rendered applications. */
export function BrowserGTProvider(props: SharedGTProviderProps) {
  const i18nConfig = getI18nConfig();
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
      setCookieValue({
        cookieName: i18nConfig.getLocaleCookieName(),
        value: resolvedLocale,
      });
      setCookieValue({
        cookieName: defaultResetLocaleCookieName,
        value: 'true',
      });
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

  useEffect(() => {
    if (!syncConditions) return;
    setCookieValue({
      cookieName: i18nConfig.getLocaleCookieName(),
      value: locale,
    });
  }, [i18nConfig, locale, props.translations, syncConditions]);

  const i18nStore = useI18nStore(props._partialTranslations);

  return (
    <InternalGTProvider
      {...props}
      locale={locale}
      setLocale={setLocale}
      i18nStore={i18nStore}
    />
  );
}

function useI18nStore(partialTranslations: boolean | undefined): I18nStore {
  const i18nStoreRef = useRef<I18nStore | null>(null);
  if (i18nStoreRef.current == null) {
    i18nStoreRef.current = partialTranslations
      ? new PartialI18nStore()
      : new I18nStore();
  }
  return i18nStoreRef.current;
}
