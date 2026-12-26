import { getI18nConfig } from '@generaltranslation/react-core/pure';
import { getRequestLocaleCandidates } from '@generaltranslation/web/internal/request';

type RequestWithHeaders = Pick<Request, 'headers'>;

/**
 * Resolve the user's locale from a Web Request.
 *
 * The configured locale cookie takes precedence over the Accept-Language
 * header. If neither contains a supported locale, the configured default
 * locale is returned.
 *
 * This is intended for incoming server requests. A Request created in the
 * browser does not automatically include document cookies or Accept-Language.
 *
 * @param request - An incoming Web Request or any object exposing a Fetch `Headers` instance.
 */
export function parseLocale(request: RequestWithHeaders): string {
  const i18nConfig = getI18nConfig();
  return i18nConfig.resolveSupportedLocale(
    getRequestLocaleCandidates(
      request.headers,
      i18nConfig.getLocaleCookieName()
    )
  );
}
