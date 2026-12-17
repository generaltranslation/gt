import { createDiagnosticMessage } from 'generaltranslation/internal';
import { createGlobalSingleton } from '../globals/createGlobalSingleton';
import { I18nConfig, type I18nConfigParams } from './I18nConfig';

const i18nConfigSingleton = createGlobalSingleton<I18nConfig>({
  namespace: 'i18n',
  key: 'i18nConfig',
  source: 'gt-i18n',
  notInitialized: () =>
    createDiagnosticMessage({
      source: 'gt-i18n',
      severity: 'Error',
      whatHappened: 'Cannot read I18nConfig before it has been initialized',
      why: 'the internal I18nConfig singleton is unavailable',
      fix: 'Initialize GT before reading locale config (call initializeGT() from your GT framework package).',
    }),
});

export const getI18nConfig = i18nConfigSingleton.get;
/**
 * Returns the config of the running code: one a scope supplies, such as gt-node's
 * withGT(), or else the global one. Shared translation functions read this one.
 */
export const getActiveI18nConfig = i18nConfigSingleton.getScoped;
export const setI18nConfig = i18nConfigSingleton.set;
export const setDefaultI18nConfig = i18nConfigSingleton.setDefault;
export const isI18nConfigInitialized = i18nConfigSingleton.isInitialized;

export function initializeI18nConfig(
  params: I18nConfigParams = {}
): I18nConfig {
  const nextI18nConfig = new I18nConfig(params);
  setI18nConfig(nextI18nConfig);
  return nextI18nConfig;
}
