import { TranslationsLoader } from '../translations-manager/translations-loaders/types';
import { defaultCacheUrl } from 'generaltranslation/internal';

/**
 * Loader translations type
 * - gt-remote: use the default remote store URL {@link defaultCacheUrl}
 * - remote: use a custom remote store URL
 * - custom: use a custom translations loader
 * - disabled: no translations loading
 */
export type LoadTranslationsType =
  | 'gt-remote'
  | 'remote'
  | 'custom'
  | 'disabled';

/**
 * Based on the configurtion return the load translations type
 *
 * cacheUrl = null means disabled
 */
export function getLoadTranslationsType(config: {
  projectId?: string;
  cacheUrl?: string | null;
  loadTranslations?: TranslationsLoader;
}): LoadTranslationsType {
  if (config.loadTranslations) {
    return 'custom';
  } else if (
    (config.cacheUrl === undefined || config.cacheUrl === defaultCacheUrl) &&
    config.projectId
  ) {
    return 'gt-remote';
  } else if (config.cacheUrl) {
    return 'remote';
  } else {
    return 'disabled';
  }
}
