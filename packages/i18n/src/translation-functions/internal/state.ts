import type { I18nCache } from '../../i18n-cache/I18nCache';
import type { I18nConfig } from '../../i18n-config/I18nConfig';
import {
  getActiveI18nCache,
  getI18nCache,
} from '../../i18n-cache/singleton-operations';
import {
  getActiveI18nConfig,
  getI18nConfig,
} from '../../i18n-config/singleton-operations';

/**
 * The config and cache a translation reads.
 */
export type TranslationState = {
  i18nConfig: I18nConfig;
  i18nCache: I18nCache;
};

/**
 * The global config and cache. A framework's own server functions translate
 * with these, even inside a scope such as gt-node's withGT().
 */
export function getGlobalTranslationState(): TranslationState {
  return { i18nConfig: getI18nConfig(), i18nCache: getI18nCache() };
}

/**
 * The config and cache of the running code: a scope's, such as gt-node's
 * withGT(), or else the global ones. gt-i18n's own translation functions use these.
 */
export function getActiveTranslationState(): TranslationState {
  return {
    i18nConfig: getActiveI18nConfig(),
    i18nCache: getActiveI18nCache(),
  };
}
