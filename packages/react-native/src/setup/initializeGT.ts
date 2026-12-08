import {
  internalInitializeGTSRA,
  setReadonlyConditionStore,
  type ReactInitializeGTParams,
} from '@generaltranslation/react-core/pure';
import { NativeConditionStore } from '../condition-store/NativeConditionStore';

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
  setReadonlyConditionStore(new NativeConditionStore());
}
