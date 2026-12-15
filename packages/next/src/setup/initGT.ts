import {
  initializeI18nConfig,
  setReactI18nCache,
} from '@generaltranslation/react-core/pure';
import { isI18nConfigInitialized } from 'gt-i18n/internal';
import { getParams, type SetupParams } from './shared';
import { ServerI18nCache, type ServerI18nCacheParams } from './ServerI18nCache';

export type ServerSetupParams = {
  i18nConfigParams: SetupParams['i18nConfigParams'];
  i18nCacheParams: ServerI18nCacheParams;
};

/**
 * Initialize GT for Next.js
 */
export function initializeGT(
  params: ServerSetupParams | undefined = getParams()
): void {
  // Every gt-next entry module calls this on import, so only the first call may set up GT.
  if (isI18nConfigInitialized()) return;
  if (!params) return;

  initializeI18nConfig(params.i18nConfigParams);

  const i18nCache = new ServerI18nCache(params.i18nCacheParams);
  setReactI18nCache(i18nCache);
}
