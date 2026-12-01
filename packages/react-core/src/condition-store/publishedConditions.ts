import type { Content } from '@generaltranslation/format';
import {
  createGlobalSingleton,
  type Hash,
  type Locale,
} from 'gt-i18n/internal';
import type { I18nStore } from '../i18n-store/I18nStore';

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
  /** What the listeners were last told of. */
  told?: Published;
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

/** Runs a listener after each change of what `readPublishedConditions()` returns, until the returned function is called. */
export function onPublishedConditionsChange(listener: () => void): () => void {
  const { listeners } = getPublishedChanges();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** What the provider that rendered last renders with, when one is mounted. */
export function readPublishedConditions(): Published | undefined {
  const published = getPublishedConditions();
  return published[published.length - 1];
}
