import type { Content } from '@generaltranslation/format';
import type { MessageTree } from '@generaltranslation/icu';
import { formatDiagnosticErrorDetails } from 'generaltranslation/diagnostics';
import {
  getWritableConditionStore,
  isWritableConditionStoreInitialized,
} from './singleton-operations';
import { createGlobalSingleton } from '../globals/createGlobalSingleton';
import type {
  Hash,
  Locale,
} from '../i18n-cache/translations-manager/TranslationsCache';
import type { ReadonlyConditionStoreInterface } from '../i18n-cache/types';
import {
  getI18nConfig,
  isI18nConfigInitialized,
} from '../i18n-config/singleton-operations';
import { createGtI18nDiagnostic } from '../logs/diagnostics';
import logger from '../logs/logger';
import type {
  LookupTreeTranslation,
  MessageTreeLookupOptions,
} from '../translation-functions/renderMessage';

/** What a mounted provider renders with. */
export type Published = {
  locale: string;
  enableI18n: boolean;
  /** The translations the provider holds, which its hooks read before the cache. */
  translations: Record<Locale, Record<Hash, Content>>;
  /** Reads a translation as the provider's hooks do. */
  lookupTranslation: LookupTreeTranslation;
  /** Sends a translation the lookup misses for runtime translation, as the provider's hooks do in dev hot reload. */
  translate: (
    tree: MessageTree,
    options: MessageTreeLookupOptions
  ) => Promise<unknown>;
};

type LocaleListener = (locale: string) => void;

// Global like the condition store, which this is not part of: an app with only a provider has none, and where a browser app has one it is the browser's own writable store, which a provider must not replace.
const currentConditions = createGlobalSingleton<{
  published: Published[];
  /** The condition store that `t` and `m` follow: it holds the one locale of the program. */
  conditionStore?: object;
  /** The config of a setup that said a provider will publish. */
  expectsPublisher?: object;
  listeners: Set<LocaleListener>;
  /** What the listeners were last told of, or null when a listener may have read something else since. */
  told?: Published | null;
  /** Tells the listeners: `onLocaleChange()` sets it, so a bundle that never listens carries none of the telling. */
  tell?: (ofChange?: boolean) => void;
  /** The telling that waits for the translations arriving with one that has arrived. */
  arrival?: Promise<void>;
}>({
  namespace: 'i18n',
  key: 'currentConditions',
  notInitialized: () => 'No conditions are current',
});

function getState() {
  if (!currentConditions.isInitialized()) {
    currentConditions.set({ published: [], listeners: new Set() });
  }
  return currentConditions.get();
}

/**
 * Runs each listener there is now, unless an earlier one stopped it. One that
 * throws or rejects is reported, so the rest still run.
 * @param ofChange Run them only if what a provider has published has changed since they were last told
 */
export function tellListeners(ofChange?: boolean): void {
  getState().tell?.(ofChange);
}

/** Tells the listeners once of the translations that arrive together in dev hot reload, however often each was read and through whichever build of this file. */
export function tellListenersOfArrival(): void {
  const state = getState();
  state.arrival ??= Promise.resolve().then(() => {
    state.arrival = undefined;
    tellListeners();
  });
}

function tell(ofChange?: boolean): void {
  const state = getState();
  const current = readPublishedConditions();
  if (ofChange && current === state.told) return;
  state.told = current;
  if (state.listeners.size === 0) return;
  const conditionStore = readFollowedConditionStore();
  // A request that fills a translation would wake the listeners of every other.
  if (!current && !conditionStore && !isPublisherExpected()) return;
  // With translation off t and m render the default locale.
  const enabled = current
    ? current.enableI18n
    : conditionStore?.getEnableI18n();
  const locale = enabled
    ? (current?.locale ?? conditionStore!.getLocale())
    : getI18nConfig().getDefaultLocale();
  const report = (error: unknown) =>
    logger.error(createListenerError(locale, error));
  // A copy: the Set itself would come back to a listener that starts listening again.
  for (const listener of Array.from(state.listeners)) {
    try {
      // Not awaited: an async listener that rejects is reported too, and does not hold up the rest.
      if (state.listeners.has(listener)) {
        Promise.resolve(listener(locale)).catch(report);
      }
    } catch (error) {
      report(error);
    }
  }
}

// A change of locale releases one set of conditions and publishes the next in the same commit, so listeners are told after it. Not queueMicrotask: old browsers have none, and fake timers hold it.
const afterCommit = () =>
  void Promise.resolve().then(() => tellListeners(true));

/**
 * Makes what a mounted provider renders with what `t` and `m` render with,
 * until the returned function is called.
 */
export function publishConditions(conditions: Published): () => void {
  const { published } = getState();
  published.push(conditions);
  afterCommit();
  return () => {
    published.splice(published.indexOf(conditions), 1);
    afterCommit();
  };
}

/** What the provider that rendered last renders with, when one is mounted. */
export function readPublishedConditions(): Published | undefined {
  const { published } = getState();
  return published[published.length - 1];
}

/**
 * Has `t` and `m` follow the condition store set up now, for a program that
 * serves one user at a time and keeps its locale there. A server's condition
 * store holds the locale of each request, which they cannot follow.
 */
export function followConditionStore(): void {
  getState().conditionStore = getWritableConditionStore();
}

/** The condition store that is followed, unless another has taken its place. */
export function readFollowedConditionStore():
  | ReadonlyConditionStoreInterface
  | undefined {
  if (!isWritableConditionStoreInitialized()) return undefined;
  const conditionStore = getWritableConditionStore();
  return conditionStore === getState().conditionStore
    ? conditionStore
    : undefined;
}

/**
 * Says that a provider will publish its conditions in the program set up now,
 * so until one does `t` and `m` render the source. For a setup that knows it
 * serves one user, such as a framework's browser entry: this package cannot
 * tell that from a server, where nothing publishes.
 */
export function expectPublisher(): void {
  getState().expectsPublisher = getI18nConfig();
}

/** Whether the setup there is now said that a provider will publish. */
export function isPublisherExpected(): boolean {
  return (
    isI18nConfigInitialized() && getState().expectsPublisher === getI18nConfig()
  );
}

/**
 * Runs a function after what `t` and `m` render may have changed, for text
 * that was already produced, such as a document title or a native menu. That
 * is after a change of locale made with `setLocale()`, which includes the
 * starting locale loading at last after it failed to in `initializeGT()`;
 * after the commit in which a provider mounts, unmounts, changes locale or is
 * hidden or revealed by Suspense; and when a translation arrives in
 * dev hot reload. After a commit it runs in a microtask, before the browser
 * paints: commits made before that microtask runs are told of once, so a
 * change one of them undoes may not run it.
 * @returns A function that stops the calls
 *
 * @example
 * const stop = onLocaleChange(() => {
 *   document.title = m(title);
 * });
 */
export function onLocaleChange(listener: LocaleListener): () => void {
  const state = getState();
  // A server that is set up tells no listener, and each request could add one.
  if (
    isI18nConfigInitialized() &&
    !isPublisherExpected() &&
    !readPublishedConditions() &&
    !readFollowedConditionStore()
  ) {
    return () => {};
  }
  state.tell = tell;
  // It may read an answer the others have not been told of yet, and that answer may change back before they are.
  if (readPublishedConditions() !== state.told) state.told = null;
  // Wrapped, so stopping one registration of a function leaves its others.
  const registered: LocaleListener = (locale) => listener(locale);
  state.listeners.add(registered);
  return () => {
    state.listeners.delete(registered);
  };
}

function createListenerError(locale: string, error: unknown): string {
  return createGtI18nDiagnostic({
    severity: 'Error',
    whatHappened: 'A locale change listener threw an error',
    reassurance: `The current locale is "${locale}"`,
    details: formatDiagnosticErrorDetails(error),
  });
}
