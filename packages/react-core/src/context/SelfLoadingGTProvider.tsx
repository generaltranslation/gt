import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import {
  useCallback,
  useContext,
  useEffect,
  useInsertionEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  readConditions,
  saveConditions,
  type ConditionStorage,
} from '../condition-store/conditionStorage';
import { getLiveSwitch } from '../utils/liveSwitch';
import { getReactI18nCache } from '../i18n-cache/singleton-operations';
import {
  LoadedI18nStore,
  sourceOnlyI18nStore,
  type I18nStore,
} from '../i18n-store/I18nStore';
import { getI18nConfig } from '../setup/i18nConfig';
import { getGTContext } from './context';
import {
  InternalGTProvider,
  type InternalGTProviderProps,
} from './InternalGTProvider';

type Conditions = Pick<
  InternalGTProviderProps,
  'locale' | 'region' | 'enableI18n'
>;

export type SelfLoadingGTProviderProps = Partial<Omit<Conditions, 'locale'>> & {
  children?: ReactNode;
  /**
   * The locale to render, or locales in order of preference. Without it, the
   * provider follows the locale the visitor last chose, then the platform's
   * languages. With it, the app decides, and nothing is saved.
   */
  locale?: string | readonly string[];
  /**
   * Rendered until the first locale's translations have loaded. It is inside
   * GT, with no translations yet, so `<T>` and the hooks render source text.
   */
  fallback?: ReactNode;
  /**
   * Called when a locale is chosen through `useSetLocale()` or
   * `<LocaleSelector>`, with the supported locale it resolves to, before that
   * locale has loaded. With a `locale` prop, this is how the app learns of the
   * choice, and the locale changes only if the app then changes the prop.
   */
  onLocaleRequest?: (locale: string) => void;
};

type Translations = InternalGTProviderProps['translations'];

const subscribeToNothing = () => () => undefined;
// One object, so the provider below does not see new translations on every render.
const NO_TRANSLATIONS: Translations = {};
// Tracks mounted outermost providers so sibling root providers never clobber page-wide splice slots.
const outermostProviders = new Set<object>();
const outermostListeners = new Set<() => void>();
const subscribeOutermost = (listener: () => void) => {
  outermostListeners.add(listener);
  return () => {
    outermostListeners.delete(listener);
  };
};
const getHasMultipleOutermost = () => outermostProviders.size > 1;
const notifyOutermost = () => {
  outermostListeners.forEach((listener) => listener());
};

/**
 * A provider that loads each locale's translations itself and changes locale
 * in place, for an app that is given none by a server. gt-react and
 * gt-react-native give it their storage.
 */
export function SelfLoadingGTProvider({
  storage,
  locale,
  region,
  enableI18n,
  fallback,
  onLocaleRequest,
  whenOutermost,
  children,
}: SelfLoadingGTProviderProps & {
  storage: ConditionStorage;
  /** Rendered beside the content unless this provider is inside another: what a platform keeps for the whole page. */
  whenOutermost?: ReactNode;
}) {
  const i18nConfig = getI18nConfig();
  const nested = useContext(getGTContext()) !== undefined;
  // False while a server's HTML hydrates. The server rendered without what
  // this browser has saved, so the first render here does too.
  const hydrated = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false
  );
  const hasMultipleOutermost = useSyncExternalStore(
    subscribeOutermost,
    getHasMultipleOutermost,
    () => false
  );
  const tokenRef = useRef<object | null>(null);
  useInsertionEffect(() => {
    if (nested) return;
    const token = (tokenRef.current ??= {});
    outermostProviders.add(token);
    return () => {
      outermostProviders.delete(token);
    };
  }, [nested]);
  useEffect(() => {
    if (nested) return;
    notifyOutermost();
    return () => {
      notifyOutermost();
    };
  }, [nested]);

  // What the visitor chose, here or on an earlier visit. A prop takes the
  // place of the matching condition, and then its setter changes nothing here.
  const [chosen, setChosen] = useState(() => ({
    ...readConditions(storage),
    localeChosenHere: false,
  }));
  const visitor = hydrated ? chosen : undefined;
  const targetLocale = i18nConfig.resolveSupportedLocale(
    typeof locale === 'object' ? [...locale] : (locale ?? visitor?.locale)
  );
  const currentEnableI18n = enableI18n ?? visitor?.enableI18n ?? true;
  // The translations this provider has loaded, by locale. It keeps them itself, as a provider that is given them does, and takes each from the shared cache once: every provider on a page writes to that cache, and another can hold a different translation of the same message.
  const [catalogs, setCatalogs] = useState(
    () => new Map<string, Translations>()
  );
  // The locale on screen, which stays there while the target locale loads.
  const [shownLocale, setShownLocale] = useState<string>();
  const [shownEnableI18n, setShownEnableI18n] = useState(currentEnableI18n);
  // Choosing the target locale again loads it again, which is how a failed load is tried again.
  const [attempt, loadAgain] = useReducer((count: number) => count + 1, 0);
  // The shared cache is asked once per request, as a load is started once: a render that comes before a later choice must not show a locale whose load that choice dropped.
  const request = `${attempt} ${targetLocale}`;
  const [asked, setAsked] = useState<string>();
  let catalog = catalogs.get(targetLocale);
  const live = !nested && !hasMultipleOutermost ? getLiveSwitch() : undefined;
  const soloLive =
    (live?.r !== undefined || live?.s !== undefined) &&
    live?.c?.() !==
      (currentEnableI18n ? targetLocale : i18nConfig.getDefaultLocale());
  // A locale that needs no load is on screen in the commit that asks for it, the first one included: React renders again with state set during a render before it commits anything.
  if (hydrated) {
    if (asked !== request) {
      setAsked(request);
      const translations =
        !catalog && getReactI18nCache().getLoadedTranslations(targetLocale);
      if (translations) {
        catalog = { [targetLocale]: translations };
        setCatalogs(new Map(catalogs).set(targetLocale, catalog));
      }
    }
    if (catalog && !soloLive && shownLocale !== targetLocale)
      setShownLocale(targetLocale);
    if (!soloLive && shownEnableI18n !== currentEnableI18n)
      setShownEnableI18n(currentEnableI18n);
  }
  const held = catalog !== undefined;
  // Saved once it has loaded, so that storage never names a locale the visitor has not seen.
  const saveLocale = locale === undefined && chosen.localeChosenHere;

  // A setter can be kept from an earlier render, so each reads what the latest one had. An insertion effect runs before any effect of the components below, which can call a setter.
  const renderState = {
    locale,
    region,
    enableI18n,
    onLocaleRequest,
    targetLocale,
  };
  const latestRender = useRef(renderState);
  useInsertionEffect(() => {
    latestRender.current = renderState;
  });

  // A setter calls this once it has chosen past the load in flight, which is before React renders that choice.
  const dropLoad = useRef<(() => void) | undefined>(undefined);
  const lastLiveSync = useRef<
    | {
        locale: string;
        enableI18n: boolean;
        attempt: number;
        promise: Promise<unknown>;
      }
    | undefined
  >(undefined);
  useEffect(() => {
    if (!hydrated) return;
    const solo = !nested && outermostProviders.size === 1;
    const liveRuntime = solo ? getLiveSwitch() : undefined;
    if (!solo) {
      lastLiveSync.current = undefined;
    }
    const canSyncLive =
      liveRuntime?.r !== undefined || liveRuntime?.s !== undefined;
    if (held && !canSyncLive) {
      if (saveLocale) saveConditions(storage, { locale: targetLocale });
      return;
    }
    let latest = true;
    dropLoad.current = () => {
      latest = false;
    };
    let livePromise: Promise<unknown> | undefined;
    if (liveRuntime && canSyncLive) {
      if (
        lastLiveSync.current?.locale === targetLocale &&
        lastLiveSync.current.enableI18n === currentEnableI18n &&
        lastLiveSync.current.attempt === attempt
      ) {
        livePromise = lastLiveSync.current.promise;
      } else {
        livePromise = Promise.resolve(
          liveRuntime.r
            ? liveRuntime.r({
                locale: targetLocale,
                enableI18n: currentEnableI18n,
              })
            : liveRuntime.s!(targetLocale)
        );
        lastLiveSync.current = {
          locale: targetLocale,
          enableI18n: currentEnableI18n,
          attempt,
          promise: livePromise,
        };
      }
    }
    const i18nCache = getReactI18nCache();
    const load = held
      ? livePromise!
      : Promise.all([
          i18nCache
            .ensureTranslations(targetLocale)
            .then(() => i18nCache.loadTranslations(targetLocale)),
          livePromise,
        ]);
    load.then(
      (result) => {
        if (!latest) return;
        if (Array.isArray(result)) {
          // The render this causes shows the locale, and this effect then saves it.
          setCatalogs((previous) =>
            new Map(previous).set(targetLocale, {
              [targetLocale]: result[0],
            })
          );
          if (livePromise) {
            setShownLocale(targetLocale);
            setShownEnableI18n(currentEnableI18n);
          }
        } else {
          setShownLocale(targetLocale);
          setShownEnableI18n(currentEnableI18n);
          if (saveLocale) saveConditions(storage, { locale: targetLocale });
        }
      },
      (error: unknown) => {
        if (!latest) return;
        console.warn(createLoadWarning(targetLocale, error));
        // With nothing loaded yet, render the source. No translations are named for the locale, so the cache keeps none and a later load can fill it.
        setShownLocale((previous) => previous ?? targetLocale);
        setShownEnableI18n(currentEnableI18n);
      }
    );
    return () => {
      latest = false;
    };
  }, [
    hydrated,
    held,
    storage,
    targetLocale,
    currentEnableI18n,
    saveLocale,
    attempt,
    nested,
    hasMultipleOutermost,
  ]);

  const setLocale = useCallback(
    (nextLocale: string) => {
      const resolvedLocale = i18nConfig.resolveSupportedLocale(nextLocale);
      const latest = latestRender.current;
      const uncontrolled = latest.locale === undefined;
      // Under a locale prop any other choice loads once the app makes it the target. Every other choice starts a load, for whatever the target is once the app has heard of it, so the one in flight is dropped first.
      if (uncontrolled || resolvedLocale === latest.targetLocale) {
        dropLoad.current?.();
        loadAgain();
      }
      if (uncontrolled) {
        setChosen((previous) => ({
          ...previous,
          locale: resolvedLocale,
          localeChosenHere: true,
        }));
      }
      // Last, so that an app that renders at once in it renders the choice above too.
      latest.onLocaleRequest?.(resolvedLocale);
    },
    [i18nConfig]
  );
  const setRegion = useCallback(
    (nextRegion: string | undefined) => {
      if (latestRender.current.region !== undefined) return;
      saveConditions(storage, { region: nextRegion });
      setChosen((previous) => ({ ...previous, region: nextRegion }));
    },
    [storage]
  );
  const setEnableI18n = useCallback(
    (nextEnableI18n: boolean) => {
      if (latestRender.current.enableI18n !== undefined) return;
      saveConditions(storage, { enableI18n: nextEnableI18n });
      setChosen((previous) => ({ ...previous, enableI18n: nextEnableI18n }));
    },
    [storage]
  );

  const i18nStoreRef = useRef<I18nStore | null>(null);
  const i18nStore = (i18nStoreRef.current ??= new LoadedI18nStore());

  const loaded = shownLocale !== undefined;
  return (
    <InternalGTProvider
      locale={shownLocale ?? targetLocale}
      translations={(loaded && catalogs.get(shownLocale)) || NO_TRANSLATIONS}
      // An empty region is no region, as it is when read back from storage.
      region={(region ?? visitor?.region) || undefined}
      enableI18n={hydrated ? shownEnableI18n : currentEnableI18n}
      setLocale={setLocale}
      setRegion={setRegion}
      setEnableI18n={setEnableI18n}
      // The fallback renders source text on the server and in the browser alike.
      i18nStore={loaded ? i18nStore : sourceOnlyI18nStore}
    >
      {!nested && whenOutermost}
      {loaded ? children : fallback}
    </InternalGTProvider>
  );
}

function createLoadWarning(locale: string, error: unknown): string {
  return createDiagnosticMessage({
    source: '@generaltranslation/react-core',
    severity: 'Warning',
    whatHappened: `Could not load translations for locale "${locale}"`,
    wayOut:
      'The locale on screen stays as it was. Choosing the locale again loads it again',
    details: formatDiagnosticErrorDetails(error),
  });
}
