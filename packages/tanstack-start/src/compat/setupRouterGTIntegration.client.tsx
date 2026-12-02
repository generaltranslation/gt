import {
  GTProvider as ReactGTProvider,
  type GTProviderProps,
} from 'gt-react/compat';
import {
  hasLiveSwitchRuntime,
  useLiveProviderConditions,
} from '../provider/GTProvider.client';
import { readGTRouterState } from '../router/createGTRouterWrap';
import { integrateRouter } from '../router/setupRouterGTIntegration.client';
import { resolveIntegrationOptions } from '../router/resolveIntegrationOptions';
import type { SetupRouterGTIntegrationOptions } from '../router/types';
import { getClientReload } from '../setup/initializeGT.client';
import { ensureDictionaryManager } from './dictionaryManager.client';
import { loadDictionaries } from './dictionaries';

function LiveCompatGTProvider(props: GTProviderProps) {
  return (
    <ReactGTProvider
      {...useLiveProviderConditions(props)}
      _reload={getClientReload()}
    />
  );
}

function GTProvider(props: GTProviderProps) {
  // The provider reads the source dictionary from the manager.
  ensureDictionaryManager();
  if (hasLiveSwitchRuntime()) {
    return <LiveCompatGTProvider {...props} />;
  }
  return <ReactGTProvider {...props} _reload={getClientReload()} />;
}

/**
 * setupRouterGTIntegration() with dictionaries: also hydrates the server's
 * dictionaries for useTranslations() and renders GTProvider from
 * 'gt-react/compat'. Call it instead of the one from 'gt-tanstack-start'.
 */
export function setupRouterGTIntegration(
  options: SetupRouterGTIntegrationOptions
): void {
  integrateRouter(resolveIntegrationOptions(options), {
    Provider: GTProvider,
    // The visitor's state, for client-only roots (ssr: false) and SPA shells.
    loadState: async (conditionStore) => {
      ensureDictionaryManager();
      const [state, dictionaries] = await Promise.all([
        readGTRouterState(conditionStore),
        loadDictionaries(conditionStore.getLocale()),
      ]);
      return { ...state, dictionaries };
    },
  });
}
