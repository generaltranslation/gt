import {
  getI18nConfig,
  getTranslateListenerKey,
  Hash,
  Locale,
} from 'gt-i18n/internal';
import type {
  StoreListener,
  TranslateEventListener,
  TranslateLookup,
  TranslateSnapshot,
  Unsubscribe,
} from './storeTypes';
import type { Content } from '@generaltranslation/format';
import { subscribeToSet } from './utils/subscriptions';
import { getReactI18nCache } from '../i18n-cache/singleton-operations';
import { lookupTranslation } from './utils/translations';
import { createRuntimeTranslationErrorLogger } from './utils/runtimeTranslationErrors';

/**
 * I18nStore gives us the ability to perform client-side updates to translations.
 * Primarily useful for dev hot reload.
 *
 * This is the stateful primitive behind lookup subscriptions and runtime
 * translation requests. It intentionally does not know whether lookups are
 * being served from SPA singletons or SRA provider snapshots; that policy lives
 * in LookupAdapter, not in this store.
 */
export class I18nStore {
  // ----- Listener Sets ----- //

  private translateListeners = new Set<TranslateEventListener>();
  private logRuntimeTranslationError = createRuntimeTranslationErrorLogger();

  private readsOnlyTranslationsSnapshot: boolean;

  /**
   * I18nCache must be already initialized
   * @param options.readsOnlyTranslationsSnapshot - When a lookup is given a translations snapshot, answer it from that snapshot alone and never from the process-wide cache, so a server render matches the browser's first render.
   */
  constructor({
    readsOnlyTranslationsSnapshot = false,
  }: { readsOnlyTranslationsSnapshot?: boolean } = {}) {
    this.readsOnlyTranslationsSnapshot = readsOnlyTranslationsSnapshot;
  }

  // ========== Translation Updates ========== //

  updateTranslations = (
    translations: Record<Locale, Record<Hash, Content>>
  ): void => {
    getReactI18nCache().updateTranslations(translations);
  };

  // ========== runtime translation ========== //

  translate = async <T extends Content>(
    lookup: TranslateLookup<T>
  ): Promise<void> => {
    return getReactI18nCache()
      .lookupTranslationWithFallback(
        lookup.locale,
        lookup.content,
        lookup.options
      )
      .then(() => {
        // A cache that expires at once loses the translation, and re-running
        // the lookup would request it again, forever.
        if (this.getTranslateSnapshot(lookup) != null) {
          this.emitTranslateEvent(lookup);
        }
      })
      .catch((error) => this.logRuntimeTranslationError(error));
  };

  // ========== UseSyncExternalStore ========== //

  // ----- Subscriptions ----- //

  // Keep subscription methods as arrow fields so hooks can pass them by
  // reference without losing access to this store instance.
  subscribeToTranslate = <T extends Content>(
    lookup: TranslateLookup<T>,
    listener: StoreListener
  ): Unsubscribe => {
    const lookupKey = getTranslateListenerKey(lookup);
    const wrappedListener: TranslateEventListener = (lookup) => {
      if (getTranslateListenerKey(lookup) === lookupKey) {
        listener();
      }
    };
    return subscribeToSet(this.translateListeners, wrappedListener);
  };

  subscribeToTranslationEvents = (
    listener: TranslateEventListener
  ): Unsubscribe => {
    return subscribeToSet(this.translateListeners, listener);
  };

  // ----- Snapshots ----- //

  getTranslateSnapshot = <T extends Content>(
    lookup: TranslateLookup<T>,
    translationsSnapshot?: Record<Locale, Record<Hash, Content>>
  ): TranslateSnapshot<T> => {
    const translation = lookupTranslation(translationsSnapshot, lookup);
    if (
      translation != null ||
      (this.readsOnlyTranslationsSnapshot &&
        translationsSnapshot &&
        lookup.locale !== getI18nConfig().getDefaultLocale())
    ) {
      return translation;
    }
    return getReactI18nCache().lookupTranslation<T>(
      lookup.locale,
      lookup.content,
      lookup.options
    );
  };

  // ----- Listener Utilities ----- //

  private emitTranslateEvent(event: TranslateLookup): void {
    this.translateListeners.forEach((listener) => listener(event));
  }
}

/**
 * The store of a provider that loaded its translations through the cache. The
 * cache has them from the loader, so the provider does not write its copy
 * back, which would replace what another provider has written since.
 */
export class LoadedI18nStore extends I18nStore {
  updateTranslations = (): void => undefined;
}

class SourceOnlyI18nStore extends I18nStore {
  getTranslateSnapshot = (): undefined => undefined;
  translate = async (): Promise<void> => undefined;
}

/**
 * The store of a tree that renders source text on purpose, as a fallback does
 * before any translations have loaded. It finds no translation and asks for
 * none, so a miss never reaches the cache, which a server and a browser fill
 * differently.
 */
export const sourceOnlyI18nStore: I18nStore =
  /* @__PURE__ */ new SourceOnlyI18nStore();
