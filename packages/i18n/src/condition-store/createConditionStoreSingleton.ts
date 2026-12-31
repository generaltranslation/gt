import { createGlobalSingleton } from '../globals/createGlobalSingleton';
import type {
  AsyncReadonlyConditionStoreInterface,
  ConditionStoreInterface,
} from '../i18n-cache/types';

export function createConditionStoreSingleton<
  T extends ConditionStoreInterface | AsyncReadonlyConditionStoreInterface,
>(notInitializedMessage: string) {
  const singleton = createGlobalSingleton<T>({
    namespace: 'i18n',
    key: 'conditionStore',
    notInitialized: () => notInitializedMessage,
  });

  return {
    getConditionStore: singleton.get,
    setConditionStore: singleton.set,
    isConditionStoreInitialized: singleton.isInitialized,
  };
}
