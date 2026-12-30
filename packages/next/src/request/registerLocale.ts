import { getAsyncConditionStore } from '../condition-store/AsyncConditionStore';
import { resolveLocaleOrDefault } from './localeValidation';

/**
 * Set the locale for the current request context.
 * Use this in Route Handlers and OG image handlers where next/root-params is unavailable.
 * Must be called at the top of the request handler before any other gt-next functions.
 *
 * @param locale - BCP 47 locale tag to bind to the current request context. Falls back to the configured default locale if invalid or unsupported.
 */
export function registerLocale(locale: string): void {
  getAsyncConditionStore().enterWith(resolveLocaleOrDefault(locale));
}
