import {
  getActiveI18nConfig,
  isI18nConfigInitialized,
} from '../../i18n-config/singleton-operations';
import type { I18nConfig } from '../../i18n-config/I18nConfig';

/** Returns the running code's config, or undefined before setup so the fallbacks still format. */
export function getFallbackI18nConfig(): I18nConfig | undefined {
  return isI18nConfigInitialized() ? getActiveI18nConfig() : undefined;
}
