import { formatDiagnosticErrorDetails } from 'generaltranslation/diagnostics';
import {
  getWritableConditionStore,
  isWritableConditionStoreInitialized,
} from '../condition-store/singleton-operations';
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
  // A copy, so a listener added by a listener waits for the next change. The change is made by now, so one that throws is reported and the rest still run.
  for (const listener of Array.from(getLocaleChanges().listeners)) {
    try {
      // Not awaited: an async listener that rejects is reported too, and does not hold up the rest.
      Promise.resolve(listener(locale)).catch(report);
    } catch (error) {
      report(error);
    }
  }
}

/** For a setup whose store starts in a locale that has not loaded, so it renders the source: listeners hear of it once, when that locale has loaded. */
export function markStartedInSource(conditionStore: object): void {
  getLocaleChanges().startedInSource.add(conditionStore);
}

/**
 * Run a function after each change of locale made with `setLocale()`, for
 * text that was already produced, such as a native menu. That includes the
 * translations of the starting locale coming in after the program started
 * without them, and a change of region or of whether translation is on.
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

/**
 * For the cache, when the translations of a locale have come in, whoever
 * asked for them: the listeners hear of it once if it is the locale of a
 * store that rendered the source until now.
 */
export function tellOfLoadedLocale(locale: string): void {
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
