import { initializeReactI18nCache } from '../i18n-cache/initializeReactI18nCache';
import type { ReactI18nCacheParams } from '../i18n-cache/ReactI18nCache';
import { initializeI18nConfig, type ReactI18nConfigParams } from './i18nConfig';

export type ReactInitializeGTParams = ReactI18nConfigParams &
  ReactI18nCacheParams;

export function internalInitializeGTSRA(config: ReactInitializeGTParams): void {
  initializeI18nConfig(config, 'server-render');
  initializeReactI18nCache(config);
}
