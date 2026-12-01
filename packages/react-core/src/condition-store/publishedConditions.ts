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

/**
 * Makes what a mounted provider renders with readable outside the component
 * tree, until the returned function is called.
 */
export function publishConditions(conditions: Published): () => void {
  const published = getPublishedConditions();
  published.push(conditions);
  return () => {
    published.splice(published.indexOf(conditions), 1);
  };
}

/** What the provider that rendered last renders with, when one is mounted. */
export function readPublishedConditions(): Published | undefined {
  const published = getPublishedConditions();
  return published[published.length - 1];
}
