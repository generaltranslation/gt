import { getReadonlyConditionStore } from '../../condition-store/singleton-operations';
import { getI18nConfig } from 'gt-i18n/internal';

// Pure helper shared by hook-based and RSC code paths. This module must stay
// free of hook/context imports so it can be reached from the components-rsc
// entrypoint.

/**
 * Returns true if the current locale requires translation
 */
export function getShouldTranslate(): boolean {
  const locale = getReadonlyConditionStore().getLocale();
  return getI18nConfig().requiresTranslation({ locale });
}
