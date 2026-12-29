import { getAsyncConditionStore } from '../async-i18n-cache/singleton-operations';

/**
 * This function wraps entry points to provide GT context
 * @param locale - Requested locale code to bind for the execution scope.
 * @param fn - Synchronous or asynchronous callback executed within the locale scope.
 */
export function withGT<T>(locale: string, fn: () => T): T {
  return getAsyncConditionStore().run<T>(locale, fn);
}
