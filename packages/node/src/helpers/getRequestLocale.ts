import { getI18nConfig, parseAcceptLanguage } from 'gt-i18n/internal';
import { getActiveNodeState } from '../setup/state';

/**
 * A request object like interface
 * @interface RequestLike
 * @property {Record<string, string | string[] | undefined>} headers - The request headers
 */
interface RequestLike {
  headers: Record<string, string | string[] | undefined>;
}

/**
 * Resolve the preferred locale from the request Accept-Language header, fallback to the default locale if no match is found
 * @param request - The request object
 * @returns The preferred locale
 *
 * @example
 * const locale = getRequestLocale({ headers: { 'accept-language': 'fr-FR,fr;q=0.9,en;q=0.8' } });
 * console.log(locale); // 'fr'
 *
 * @example
 * app.get('/', (req, res) => {
 *   const locale = getRequestLocale(req);
 *   withGT(locale, () => {
 *     res.send(`Locale: ${locale}`);
 *   });
 * });
 */
export function getRequestLocale(request: RequestLike): string {
  // Setup: this runs before withGT(), where the global slot may hold another integration's config
  const i18nConfig = getActiveNodeState()?.i18nConfig ?? getI18nConfig();

  // Get the accept-language header
  const acceptLanguage = request.headers['accept-language'];
  const preferredLocales = parseAcceptLanguage(acceptLanguage);
  return (
    i18nConfig.determineLocale(preferredLocales) ||
    i18nConfig.getDefaultLocale()
  );
}
