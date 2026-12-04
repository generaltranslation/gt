import {
  createStoredConditionStore,
  type ConditionStorage,
} from '@generaltranslation/react-core/components';
import {
  internalInitializeGTSRA,
  type ReactInitializeGTParams,
} from '@generaltranslation/react-core/pure';
import { readNativeLocales } from '../utils/getLocale';
import { nativeStoreGet, nativeStoreSet } from '../utils/nativeStore';

const nativeStorage: ConditionStorage = {
  readLocale: readNativeLocales,
  get: (name) => nativeStoreGet(name) ?? undefined,
  set: nativeStoreSet,
};

/**
 * Initialize GT for React Native, with a condition store that keeps the
 * user's locale in native storage. Translations never expire in the app, so
 * `cacheExpiryTime` is ignored.
 */
export function initializeGT(config: ReactInitializeGTParams): void {
  internalInitializeGTSRA({
    ...config,
    // The provider loads a locale once, so the cache has to keep it.
    cacheExpiryTime: null,
  });
  createStoredConditionStore(nativeStorage);
}
