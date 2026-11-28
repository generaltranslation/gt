import type { InitializeGTParams } from './types';
import { I18nCache, I18nConfig } from 'gt-i18n/internal';
import { AsyncConditionStore } from '../async-i18n-cache/AsyncConditionStore';
import { addRuntimeCredentials } from './runtimeCredentials';
import { runInNodeState, setNodeState } from './state';

/**
 * Configure GT for node runtime. This must be called to setup GT for node runtime.
 * @param {InitializeGTParams} config - The configuration for the GT instance
 * TODO: auto detect if can find gt.config.json files
 */
export function initializeGT(params: InitializeGTParams): void {
  const config = addRuntimeCredentials(params);
  const i18nConfig = new I18nConfig(config);
  const conditionStore = new AsyncConditionStore();
  // The cache reads the config while it is built, and the global slot may belong to another integration.
  const i18nCache = runInNodeState(
    { i18nConfig },
    () => new I18nCache<string>(config)
  );

  setNodeState({ i18nConfig, i18nCache, conditionStore });
}
