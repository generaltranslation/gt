import { setAsyncConditionStore } from '../async-i18n-cache/singleton-operations';
import type { InitializeGTParams } from './types';
import {
  I18nCache,
  initializeI18nConfig,
  setI18nCache,
} from 'gt-i18n/internal';
import { AsyncConditionStore } from '../async-i18n-cache/AsyncConditionStore';
import { resolveCredentials } from 'generaltranslation/internal';

// TODO: auto detect if can find gt.config.json files
/**
 * Configure GT for node runtime. This must be called to setup GT for node runtime.
 * @param params - Runtime configuration for locales, translation loading, caching, and credentials.
 */
export function initializeGT(params: InitializeGTParams): void {
  // The only read of the environment: a variable set after this call is not used.
  const config = { ...params, ...resolveCredentials(params, process.env) };

  initializeI18nConfig(config);

  const i18nCache = new I18nCache(config);
  const conditionStore = new AsyncConditionStore();

  setI18nCache(i18nCache);
  setAsyncConditionStore(conditionStore);
}
