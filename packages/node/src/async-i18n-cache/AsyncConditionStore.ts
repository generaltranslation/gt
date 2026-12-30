import { AsyncLocalStorage } from 'node:async_hooks';
import {
  getI18nConfig,
  type ScopedConditionStoreInterface,
} from 'gt-i18n/internal';

type Store = {
  locale: string;
};

const OUTSIDE_SCOPE_MESSAGE =
  'AsyncConditionStore: getLocale() called outside of a withGT() scope.';

type AsyncConditionStoreConstructorParams = {
  store?: AsyncLocalStorage<Store>;
};

/**
 * Condition store implementation that uses AsyncLocalStorage.
 */
export class AsyncConditionStore implements ScopedConditionStoreInterface {
  private store: AsyncLocalStorage<Store>;

  constructor({ store }: AsyncConditionStoreConstructorParams = {}) {
    this.store = store ?? new AsyncLocalStorage();
  }

  /**
   * TODO: should this be a static function
   * */
  run<T>(locale: string, callback: () => T): T {
    return this.store.run(
      { locale: getI18nConfig().resolveSupportedLocale(locale) },
      callback
    );
  }

  getLocale(): string {
    const store = this.store.getStore();
    if (!store) {
      if (process.env.NODE_ENV === 'production') {
        console.warn(OUTSIDE_SCOPE_MESSAGE);
        return getI18nConfig().getDefaultLocale();
      }
      throw new Error(OUTSIDE_SCOPE_MESSAGE);
    }
    return store.locale;
  }

  setLocale = (_locale: string): void => {};
}
