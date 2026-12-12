import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import {
  useCallback,
  useContext,
  useEffect,
  useInsertionEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { onLocaleChange, setLocale as setStoreLocale } from 'gt-i18n';
import {
  getConditionStore,
  isConditionStoreInitialized,
} from '../condition-store/singleton-operations';
import { getReactI18nCache } from '../i18n-cache/singleton-operations';
import {
  ensureGlobalTranslationsSnapshot,
  getLoadedSnapshotTranslations,
} from '../translations-snapshot/loadGlobalTranslationsSnapshot';
import { isTranslationsSnapshotLoaderInitialized } from '../translations-snapshot/singleton-operations';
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

export type SelfLoadingGTProviderProps = {
  children?: ReactNode;
  /**
   * The locale to render, or locales in order of preference. Without it, the
   * provider follows the condition store. With it, only the components below
   * change: the store and the code outside components do not.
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
  isConditionStoreInitialized() ? getConditionStore() : undefined;
const readLocale = () => readStore()?.getLocale();
// One object, so the provider below does not see new translations on every render.
const NO_TRANSLATIONS: Translations = {};

function getLoadedTranslations(locale: string) {
  return process.env.NODE_ENV === 'production' &&
    isTranslationsSnapshotLoaderInitialized()
    ? getLoadedSnapshotTranslations(locale)
    : getReactI18nCache().getLoadedTranslations(locale);
}

async function loadTranslations(locale: string) {
  if (
    process.env.NODE_ENV === 'production' &&
    isTranslationsSnapshotLoaderInitialized()
  ) {
    await ensureGlobalTranslationsSnapshot(locale);
    return getLoadedSnapshotTranslations(locale);
  }
  const cache = getReactI18nCache();
  await cache.ensureTranslations(locale);
  return cache.loadTranslations(locale);
}

/**
 * A provider that loads each locale's translations itself and changes locale
 * in place, for an app that is given none by a server. It follows the
 * condition store, so the code outside components reads what is on screen.
 */
export function SelfLoadingGTProvider({
  locale,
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
  // What the store holds, or nothing while a server's HTML hydrates; a locale prop overrides it, and the setter then changes nothing here.
  const storeLocale = useSyncExternalStore(
    onLocaleChange,
    readLocale,
    readNothing
  );
  const candidates = locale ?? storeLocale;
  const targetLocale = useMemo(
    () =>
      i18nConfig.resolveSupportedLocale(
        typeof candidates === 'object' ? [...candidates] : candidates
      ),
    [i18nConfig, candidates]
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
      const translations = !catalog && getLoadedTranslations(targetLocale);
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
    onLocaleRequest,
    targetLocale,
  });
  useInsertionEffect(() => {
    latestRender.current = {
      locale,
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
    loadTranslations(targetLocale).then(
      (translations) => {
        if (!latest || !translations) return;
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
  // A change heard while the target has not loaded can be its translations arriving from outside components.
  useEffect(() => (held ? undefined : onLocaleChange(loadAgain)), [held]);

  const setLocale = useCallback(
    (nextLocale: string) => {
      const resolvedLocale = i18nConfig.resolveSupportedLocale(nextLocale);
      const latest = latestRender.current;
      // Choosing the target again retries its load; under a locale prop, another choice loads once the app makes it the target.
      if (resolvedLocale === latest.targetLocale) {
        dropLoad.current?.();
        loadAgain();
      }
      if (latest.locale === undefined && readStore()) {
        // The store changes, and saves, only once the locale has loaded.
        setStoreLocale(resolvedLocale).catch((error: unknown) =>
          console.warn(createLoadWarning(resolvedLocale, error))
        );
      }
      // Last, so that an app that renders at once in it renders the choice above too.
      latest.onLocaleRequest?.(resolvedLocale);
    },
    [i18nConfig]
  );

  const i18nStoreRef = useRef<I18nStore | null>(null);
  const loaded = shownLocale !== undefined;
  let i18nStore: I18nStore | undefined;
  if (process.env.NODE_ENV !== 'production') {
    i18nStoreRef.current ??= new LoadedI18nStore();
    i18nStore = loaded ? i18nStoreRef.current : sourceOnlyI18nStore;
  }
  return (
    <InternalGTProvider
      locale={shownLocale ?? targetLocale}
      translations={(loaded && catalogs.get(shownLocale)) || NO_TRANSLATIONS}
      setLocale={setLocale}
      // The fallback renders source text on the server and in the browser alike.
      sourceOnly={!loaded}
      i18nStore={i18nStore}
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
