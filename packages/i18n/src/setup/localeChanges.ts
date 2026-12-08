import { formatDiagnosticErrorDetails } from 'generaltranslation/diagnostics';
import {
  getWritableConditionStore,
  isWritableConditionStoreInitialized,
} from '../condition-store/singleton-operations';
import {
  getI18nCache,
  isI18nCacheInitialized,
} from '../i18n-cache/singleton-operations';
import { createGlobalSingleton } from '../globals/createGlobalSingleton';
import { createGtI18nDiagnostic } from '../logs/diagnostics';
import logger from '../logs/logger';

type LocaleListener = (locale: string) => void;

// Global like the locale itself, so the CommonJS and the ES module build of
// this file agree on who is listening and on which change is the latest.
const localeChanges = createGlobalSingleton<{
  listeners: Set<LocaleListener>;
  latest: number;
  /** The condition stores that render source text because their starting locale has not loaded. */
  startedInSource: WeakSet<object>;
}>({
  namespace: 'i18n',
  key: 'localeChanges',
  notInitialized: () => 'No locale change has been made',
});

export function getLocaleChanges() {
  if (!localeChanges.isInitialized()) {
    localeChanges.set({
      listeners: new Set(),
      latest: 0,
      startedInSource: new WeakSet(),
    });
  }
  return localeChanges.get();
}

export function tellListeners(locale: string): void {
  const report = (error: unknown) =>
    logger.error(createListenerError(locale, error));
  // A copy, so a listener added by a listener waits for the next change.
  for (const listener of Array.from(getLocaleChanges().listeners)) {
    try {
      // Not awaited: an async listener that rejects is reported too, and does not hold up the rest.
      Promise.resolve(listener(locale)).catch(report);
    } catch (error) {
      report(error);
    }
  }
}

/** Marks a store whose starting locale has not loaded, so listeners hear once when it has. */
export function markStartedInSource(conditionStore: object): void {
  getLocaleChanges().startedInSource.add(conditionStore);
}

/**
 * Run a function after each change of locale made with `setLocale()`, for
 * text that was already produced, such as a native menu. It also runs when
 * the starting locale's translations arrive late, and when the region or
 * whether translation is on changes.
 * @returns A function that stops the calls
 *
 * @example
 * const stop = onLocaleChange(() => rebuildMenu());
 */
export function onLocaleChange(listener: LocaleListener): () => void {
  const { listeners } = getLocaleChanges();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function createListenerError(locale: string, error: unknown): string {
  return createGtI18nDiagnostic({
    severity: 'Error',
    whatHappened: 'A locale change listener threw an error',
    reassurance: `The change was made, and the locale is "${locale}"`,
    details: formatDiagnosticErrorDetails(error),
  });
}

/** Called by the cache when a locale has loaded: tells the listeners once if a marked store is in that locale. */
export function tellOfLoadedLocale(cache: object, locale: string): void {
  // A cache that a later setup replaced still finishes its loads, and nothing renders from it.
  if (!isI18nCacheInitialized() || getI18nCache() !== cache) return;
  if (!isWritableConditionStoreInitialized()) return;
  const conditionStore = getWritableConditionStore();
  const { startedInSource } = getLocaleChanges();
  // Read the locale of a marked store only: the store of a server has one per request.
  if (
    startedInSource.has(conditionStore) &&
    conditionStore.getLocale() === locale
  ) {
    startedInSource.delete(conditionStore);
    tellListeners(locale);
  }
}
