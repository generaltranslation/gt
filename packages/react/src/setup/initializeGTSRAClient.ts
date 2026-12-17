import {
  initializeBrowserI18n,
  setConditionStore,
  type ReactInitializeGTParams,
} from '@generaltranslation/react-core/pure';
import { CookieConditionStore } from '../condition-store/CookieConditionStore';
import { addRuntimeCredentials } from '@generaltranslation/web';

/**
 * Initialize GT for client-side rendering, with a condition store that keeps
 * the visitor's locale in cookies. Translations never expire in the browser,
 * so `cacheExpiryTime` is ignored.
 */
export function initializeGTSRAClient(config: ReactInitializeGTParams): void {
  initializeBrowserI18n(
    addRuntimeCredentials(
      {
        ...config,
        // Translations arrive through updateTranslations(), and an expired
        // locale would drop them.
        cacheExpiryTime: null,
      },
      'gt-react'
    )
  );
  setConditionStore(new CookieConditionStore());
}
