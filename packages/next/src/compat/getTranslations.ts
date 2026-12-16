import {
  getTranslationsInternal,
  type TFunctionType,
} from 'gt-i18n/internal/compat';
import { use } from '../utils/use';
import { getRequestConditions } from '../request/getRequestConditions';
import { ensureNextDictionaryManager } from './dictionaries';

/**
 * Returns the dictionary translation function `t` for the current request.
 *
 * @param rootId - Optional dot-delimited key prefix prepended to every lookup on the returned translation function.
 *
 * @example
 * const t = await getTranslations('user');
 * console.log(t('name')); // Translates the entry 'user.name'
 */
export async function getTranslations(rootId?: string): Promise<TFunctionType> {
  ensureNextDictionaryManager();
  const conditions = await getRequestConditions();
  return getTranslationsInternal({
    locale: conditions._locale,
    rootId,
  });
}

/**
 * Returns the dictionary translation function `t`.
 *
 * @param rootId - Optional dot-delimited key prefix prepended to every lookup on the returned translation function.
 *
 * @example
 * const t = useTranslations('user');
 * console.log(t('name')); // Translates the entry 'user.name'
 */
export function useTranslations(rootId?: string): TFunctionType {
  return use(getTranslations(rootId));
}
