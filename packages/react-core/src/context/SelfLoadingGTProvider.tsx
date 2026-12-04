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
import { onLocaleChange, setLocale as setStoreLocale } from 'gt-i18n';
import {
  setEnableI18n as setStoreEnableI18n,
  setRegion as setStoreRegion,
} from 'gt-i18n/internal';
import {
  getReadonlyConditionStore,
  isReadonlyConditionStoreInitialized,
} from '../condition-store/singleton-operations';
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
   * provider follows the condition store that `initializeGT()` created, which
   * starts from what the visitor last chose, then the platform's languages.
   * With it, the app decides for the components below, and the store and the
   * code outside components are left as they are.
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
const readNothing = () => undefined;
// Undefined where no store was set up: the provider then renders the default locale unless it is given one.
const readStore = () =>
  isReadonlyConditionStoreInitialized()
    ? getReadonlyConditionStore()
    : undefined;
const readLocale = () => readStore()?.getLocale();
const readRegion = () => readStore()?.getRegion();
const readEnableI18n = () => readStore()?.getEnableI18n();
// One object, so the provider below does not see new translations on every render.
const NO_TRANSLATIONS: Translations = {};

/**
 * A provider that loads each locale's translations itself and changes locale
 * in place, for an app that is given none by a server. The condition store
 * keeps the locale, the region and whether translation is on, and this
 * follows it, so the code outside components reads what is on screen.
 */
export function SelfLoadingGTProvider({
  locale,
  region,
  enableI18n,
  fallback,
  onLocaleRequest,
  whenOutermost,
  children,
}: SelfLoadingGTProviderProps & {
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
  // What the condition store holds, which changes once a chosen locale has loaded, and nothing while a server's HTML hydrates. A prop takes the place of the matching condition, and then its setter changes nothing here.
  const storeLocale = useSyncExternalStore(
    onLocaleChange,
    readLocale,
    readNothing
  );
  const storeRegion = useSyncExternalStore(
    onLocaleChange,
    readRegion,
    readNothing
  );
  const storeEnableI18n = useSyncExternalStore(
    onLocaleChange,
    readEnableI18n,
    readNothing
  );
  const targetLocale = i18nConfig.resolveSupportedLocale(
    typeof locale === 'object' ? [...locale] : (locale ?? storeLocale)
  );
  // The translations this provider has loaded, by locale. It keeps them itself, as a provider that is given them does, and takes each from the shared cache once: every provider on a page writes to that cache, and another can hold a different translation of the same message.
  const [catalogs, setCatalogs] = useState(
    () => new Map<string, Translations>()
  );
  // The locale on screen, which stays there while the target locale loads.
  const [shownLocale, setShownLocale] = useState<string>();
  // Choosing the target locale again loads it again, which is how a failed load is tried again.
  const [attempt, loadAgain] = useReducer((count: number) => count + 1, 0);
  // The shared cache is asked once per request, as a load is started once: a render that comes before a later choice must not show a locale whose load that choice dropped.
  const request = `${attempt} ${targetLocale}`;
  const [asked, setAsked] = useState<string>();
  let catalog = catalogs.get(targetLocale);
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
    if (catalog && shownLocale !== targetLocale) setShownLocale(targetLocale);
  }
  const held = catalog !== undefined;

  // A setter can be kept from an earlier render, so each reads what the latest one had. An insertion effect runs before any effect of the components below, which can call a setter.
  const latestRender = useRef({
    locale,
    region,
    enableI18n,
    onLocaleRequest,
    targetLocale,
  });
  useInsertionEffect(() => {
    latestRender.current = {
      locale,
      region,
      enableI18n,
      onLocaleRequest,
      targetLocale,
    };
  });

  // A setter calls this once it has chosen past the load in flight, which is before React renders that choice.
  const dropLoad = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    if (!hydrated || held) return;
    let latest = true;
    dropLoad.current = () => {
      latest = false;
    };
    const i18nCache = getReactI18nCache();
    i18nCache
      .ensureTranslations(targetLocale)
      .then(() => i18nCache.loadTranslations(targetLocale))
      .then(
        (translations) => {
          if (!latest) return;
          setCatalogs((previous) =>
            new Map(previous).set(targetLocale, {
              [targetLocale]: translations,
            })
          );
        },
        (error: unknown) => {
          if (!latest) return;
          console.warn(createLoadWarning(targetLocale, error));
          // With nothing loaded yet, render the source. No translations are named for the locale, so the cache keeps none and a later load can fill it.
          setShownLocale((previous) => previous ?? targetLocale);
        }
      );
    return () => {
      latest = false;
    };
  }, [hydrated, held, targetLocale, attempt]);
  // While the target's translations are not here, the listeners being told can be them coming in, as when something outside components loads what failed to load here.
  useEffect(() => (held ? undefined : onLocaleChange(loadAgain)), [held]);

  const setLocale = useCallback(
    (nextLocale: string) => {
      const resolvedLocale = i18nConfig.resolveSupportedLocale(nextLocale);
      const latest = latestRender.current;
      // Choosing the target again loads it again, here, for whatever the target is once the app has heard of the choice. Under a locale prop any other choice loads once the app makes it the target.
      if (resolvedLocale === latest.targetLocale) {
        dropLoad.current?.();
        loadAgain();
      }
      if (latest.locale === undefined && readStore()) {
        // The store changes once the locale has loaded, and saves it then, so neither it nor the screen names a locale the visitor has not seen.
        setStoreLocale(resolvedLocale).catch((error: unknown) =>
          console.warn(createLoadWarning(resolvedLocale, error))
        );
      }
      // Last, so that an app that renders at once in it renders the choice above too.
      latest.onLocaleRequest?.(resolvedLocale);
    },
    [i18nConfig]
  );
  const setRegion = useCallback((nextRegion: string | undefined) => {
    if (latestRender.current.region !== undefined || !readStore()) return;
    setStoreRegion(nextRegion);
  }, []);
  const setEnableI18n = useCallback((nextEnableI18n: boolean) => {
    if (latestRender.current.enableI18n !== undefined || !readStore()) return;
    setStoreEnableI18n(nextEnableI18n);
  }, []);

  const i18nStoreRef = useRef<I18nStore | null>(null);
  if (i18nStoreRef.current == null) {
    i18nStoreRef.current = new LoadedI18nStore();
  }

  const loaded = shownLocale !== undefined;
  return (
    <InternalGTProvider
      locale={shownLocale ?? targetLocale}
      translations={(loaded && catalogs.get(shownLocale)) || NO_TRANSLATIONS}
      // An empty region is no region, as it is when read back from storage.
      region={(region ?? storeRegion) || undefined}
      enableI18n={enableI18n ?? storeEnableI18n ?? true}
      setLocale={setLocale}
      setRegion={setRegion}
      setEnableI18n={setEnableI18n}
      // The fallback renders source text on the server and in the browser alike.
      i18nStore={loaded ? i18nStoreRef.current : sourceOnlyI18nStore}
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
