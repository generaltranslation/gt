import {
  createStoredConditionStore,
  type ConditionStorage,
} from '@generaltranslation/react-core/components';
import {
  internalInitializeGTSRA,
  type ReactInitializeGTParams,
} from '@generaltranslation/react-core/pure';
import { getCookieValue, setCookieValue } from '../condition-store/cookies';
import { readBrowserLocale } from '../condition-store/readBrowserLocale';
import { addRuntimeCredentials } from './runtimeCredentials';

/** The cookies a server-rendered app reads. */
const cookieStorage: ConditionStorage = {
  readLocale: readBrowserLocale,
  get: (cookieName) => getCookieValue({ cookieName }),
  set: (cookieName, value) => setCookieValue({ cookieName, value }),
};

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
  createStoredConditionStore(cookieStorage);
}
