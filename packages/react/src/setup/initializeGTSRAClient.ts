import {
  internalInitializeGTSRA,
  type ReactInitializeGTParams,
} from '@generaltranslation/react-core/pure';
import { CookieConditionStore } from '../condition-store/CookieConditionStore';
import { setReadonlyConditionStore } from '../condition-store/singleton-operations';
import { addRuntimeCredentials } from './runtimeCredentials';

/**
 * Initialize GT for client-side rendering, with a condition store that keeps
 * the visitor's locale in cookies. Translations never expire in the browser,
 * so `cacheExpiryTime` is ignored.
 */
export function initializeGTSRAClient(config: ReactInitializeGTParams): void {
  internalInitializeGTSRA(
    addRuntimeCredentials({
      ...config,
      // Translations arrive through updateTranslations(), and an expired
      // locale would drop them.
      cacheExpiryTime: null,
    })
  );
  setReadonlyConditionStore(new CookieConditionStore());
}
