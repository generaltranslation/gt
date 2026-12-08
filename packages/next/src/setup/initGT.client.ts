import { internalInitializeGTSRA } from '@generaltranslation/react-core/pure';
import { isI18nConfigInitialized } from 'gt-i18n/internal';
import { getParams, type SetupParams } from './shared';

/**
 * Initialize GT for Next.js client entrypoints.
 */
export function initializeGTClient(
  params: SetupParams | undefined = getParams()
): void {
  // Every gt-next client entry module calls this on import, so only the first call may set up GT.
  if (isI18nConfigInitialized()) return;
  if (!params) return;

  internalInitializeGTSRA({
    ...params.i18nConfigParams,
    ...params.i18nCacheParams,
    /**
     * Always disable cache expiry for client-side lookups.
     * Translations are exclusively passed from server to client, so the
     * client has no loader to refresh expired entries.
     */
    cacheExpiryTime: null,
  });
}
