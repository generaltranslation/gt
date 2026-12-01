import type { Content } from '@generaltranslation/format';
import {
  createGlobalSingleton,
  type Hash,
  type Locale,
} from 'gt-i18n/internal';
import type { I18nStore } from '../i18n-store/I18nStore';
import { subscribeToSet } from '../i18n-store/utils/subscriptions';

export type Published = {
  locale: string;
  enableI18n: boolean;
  /** The translations the provider holds, which its hooks read before the cache. */
  translations: Record<Locale, Record<Hash, Content>>;
  /** Where its hooks look up a translation, given the translations it holds. */
  i18nStore: I18nStore;
};

// Not the condition store: an app with only a provider has none, and where a browser app has one it is the browser's own writable store, which a provider must not replace.
const publishedConditions = createGlobalSingleton<Published[]>({
  namespace: 'reactCore',
  key: 'publishedConditions',
  notInitialized: () => 'No provider has published its conditions',
});

function getPublishedConditions(): Published[] {
  if (!publishedConditions.isInitialized()) publishedConditions.set([]);
  return publishedConditions.get();
}

// Global like the published conditions, so the CommonJS and the ES module build of this file agree on who is listening.
const publishedChanges = createGlobalSingleton<{
  listeners: Set<() => void>;
  /** What the listeners were last told of, or null when a listener may have read something else since. */
  told?: Published | null;
}>({
  namespace: 'reactCore',
  key: 'publishedChanges',
  notInitialized: () => 'No listener has been added',
});

function getPublishedChanges() {
  if (!publishedChanges.isInitialized()) {
    publishedChanges.set({ listeners: new Set() });
  }
  return publishedChanges.get();
}

/**
 * Runs each listener there is now, unless an earlier one stopped it. One that
 * throws is reported, so the rest still run.
 * @param ofChange Run them only if what a provider has published has changed since they were last told
 */
export function tellListeners(ofChange?: boolean): void {
  const changes = getPublishedChanges();
  const current = readPublishedConditions();
  if (ofChange && current === changes.told) return;
  changes.told = current;
  // A copy: the Set itself would come back to a listener that starts listening again.
  Array.from(changes.listeners).forEach((listener) => {
    try {
      if (changes.listeners.has(listener)) listener();
    } catch (error) {
      console.error(error);
    }
  });
}

// A change of locale releases one set of conditions and publishes the next in the same commit, so listeners are told after it. Not queueMicrotask: old browsers have none, and fake timers hold it.
const afterCommit = () =>
  void Promise.resolve().then(() => tellListeners(true));

/**
 * Makes what a mounted provider renders with readable outside the component
 * tree, until the returned function is called.
 */
export function publishConditions(conditions: Published): () => void {
  const published = getPublishedConditions();
  published.push(conditions);
  afterCommit();
  return () => {
    published.splice(published.indexOf(conditions), 1);
    afterCommit();
  };
}

/**
 * Runs a function after what `getCurrentMessages()` returns changes: when a
 * provider mounts or unmounts, shows another locale, publishes the
 * translations it has loaded, or is hidden or shown again by Suspense. For
 * text produced outside components, such as a document title, which has to be
 * produced again. It runs in a microtask after the commit, before the browser
 * paints, with the latest answer in place: commits made before that microtask
 * runs are told of once, so a change one of them undoes may not run it. A
 * translation that only
 * reaches the cache, such as one a nested provider holds or a split
 * translations file that arrives late, does not run it.
 * @returns A function that stops the calls
 *
 * @example
 * const stop = onCurrentMessagesChange(() => {
 *   document.title = (getCurrentMessages() ?? mFallback)(title);
 * });
 */
export function onCurrentMessagesChange(listener: () => void): () => void {
  const changes = getPublishedChanges();
  // It may read an answer the others have not been told of yet, and that answer may change back before they are.
  if (readPublishedConditions() !== changes.told) changes.told = null;
  // Wrapped, so stopping one registration of a function leaves its others.
  return subscribeToSet(changes.listeners, () => listener());
}

/** What the provider that rendered last renders with, when one is mounted. */
export function readPublishedConditions(): Published | undefined {
  const published = getPublishedConditions();
  return published[published.length - 1];
}
