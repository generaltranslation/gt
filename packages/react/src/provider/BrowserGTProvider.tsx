import { I18nStore, getI18nConfig } from '@generaltranslation/react-core/pure';
import { InternalGTProvider } from '@generaltranslation/react-core/components';
import { getGTContext } from '@generaltranslation/react-core/hooks';
import { defaultResetLocaleCookieName } from 'gt-i18n/internal/cookies';
import {
  useCallback,
  useContext,
  useEffect,
  useInsertionEffect,
  useRef,
  useState,
} from 'react';
import type { SharedGTProviderProps } from './GTProviderProps';
import {
  reloadPage,
  syncLiveSwitch,
} from '../condition-store/BrowserConditionStore';
import { setCookieValue } from '../condition-store/cookies';

type Conditions = Parameters<NonNullable<SharedGTProviderProps['_reload']>>[0];

const setCookie = (cookieName: string, value: string) =>
  setCookieValue({ cookieName, value });

/** Client-side provider for server-rendered applications. */
export function BrowserGTProvider(props: SharedGTProviderProps) {
  const i18nConfig = getI18nConfig();
  const nested = useContext(getGTContext()) !== undefined;
  const propLocale = props.locale;
  const propRegion = props.region;
  const propEnableI18n = props.enableI18n ?? true;
  const propKey = `${propLocale}\0${propRegion ?? ''}\0${propRegion === undefined}\0${propEnableI18n}`;
  const syncConditions = props._syncConditions ?? true;
  const [prevPropKey, setPrevPropKey] = useState(propKey);
  const [override, setOverride] = useState<Conditions | null>(null);
  if (prevPropKey !== propKey) {
    setPrevPropKey(propKey);
    setOverride(null);
  }
  const activeOverride = prevPropKey === propKey ? override : null;
  const locale = activeOverride ? activeOverride.locale : propLocale;
  const region = activeOverride ? activeOverride.region : propRegion;
  const enableI18n = activeOverride
    ? activeOverride.enableI18n
    : propEnableI18n;

  const propGenRef = useRef(0);
  const lastPropKeyRef = useRef(propKey);
  const pendingRef = useRef<{ gen: number; value: Conditions } | null>(null);
  const seqRef = useRef(0);

  useInsertionEffect(() => {
    if (lastPropKeyRef.current !== propKey) {
      lastPropKeyRef.current = propKey;
      propGenRef.current++;
      pendingRef.current = null;
      seqRef.current++;
    }
  }, [propKey]);
  useInsertionEffect(
    () => () => {
      seqRef.current++;
    },
    []
  );

  const applyUpdate = useCallback(
    (patch: Partial<Conditions>) => {
      const gen = propGenRef.current;
      const base =
        pendingRef.current?.gen === gen
          ? pendingRef.current.value
          : { locale, region, enableI18n };
      const next: Conditions = { ...base, ...patch };
      if (props._reload) {
        props._reload(next);
        return;
      }
      const seq = ++seqRef.current;
      pendingRef.current = { gen, value: next };
      const result = reloadPage(next);
      if (result === true) {
        setOverride(next);
      } else if (
        typeof result === 'object' &&
        result !== null &&
        'then' in result
      ) {
        Promise.resolve(result).then(
          () => {
            if (seqRef.current === seq && propGenRef.current === gen) {
              pendingRef.current = null;
              setOverride(next);
            }
          },
          () => {
            if (seqRef.current === seq) {
              pendingRef.current = null;
            }
          }
        );
      } else if (seqRef.current === seq) {
        pendingRef.current = null;
      }
    },
    [props._reload, locale, region, enableI18n]
  );
  const setLocale = useCallback(
    (nextLocale: string) => {
      const resolvedLocale = i18nConfig.resolveSupportedLocale(nextLocale);
      setCookie(i18nConfig.getLocaleCookieName(), resolvedLocale);
      setCookie(defaultResetLocaleCookieName, 'true');
      applyUpdate({ locale: resolvedLocale });
    },
    [i18nConfig, applyUpdate]
  );
  const setRegion = useCallback(
    (nextRegion: string | undefined) => {
      setCookie(i18nConfig.getRegionCookieName(), nextRegion ?? '');
      applyUpdate({ region: nextRegion });
    },
    [i18nConfig, applyUpdate]
  );
  const setEnableI18n = useCallback(
    (nextEnableI18n: boolean) => {
      setCookie(
        i18nConfig.getEnableI18nCookieName(),
        nextEnableI18n ? 'true' : 'false'
      );
      applyUpdate({ enableI18n: nextEnableI18n });
    },
    [i18nConfig, applyUpdate]
  );

  const lastSyncedPropKeyRef = useRef(propKey);
  useEffect(() => {
    if (lastSyncedPropKeyRef.current === propKey) return;
    lastSyncedPropKeyRef.current = propKey;
    if (!props._reload && !nested && syncConditions) {
      void syncLiveSwitch({
        locale: propLocale,
        region: propRegion,
        enableI18n: propEnableI18n,
      });
    }
  }, [
    propKey,
    propLocale,
    propRegion,
    propEnableI18n,
    props._reload,
    nested,
    syncConditions,
  ]);

  useEffect(() => {
    if (!syncConditions) return;
    setCookie(i18nConfig.getLocaleCookieName(), locale);
    if (region !== undefined) {
      setCookie(i18nConfig.getRegionCookieName(), region);
    }
    setCookie(
      i18nConfig.getEnableI18nCookieName(),
      enableI18n ? 'true' : 'false'
    );
  }, [
    i18nConfig,
    locale,
    region,
    enableI18n,
    props.translations,
    syncConditions,
  ]);

  const i18nStoreRef = useRef<I18nStore | null>(null);

  return (
    <InternalGTProvider
      {...props}
      locale={locale}
      region={region}
      enableI18n={enableI18n}
      setLocale={setLocale}
      setRegion={setRegion}
      setEnableI18n={setEnableI18n}
      i18nStore={(i18nStoreRef.current ??= new I18nStore())}
    />
  );
}
