import { setCookie } from '@tanstack/react-start/server';
import { getI18nConfig } from '@generaltranslation/react-core/pure';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { getCookieValue } from 'gt-i18n/internal/cookies';
import type { ConfiguredLocale } from 'gt-i18n/internal';
import { parseAcceptLanguage } from 'gt-i18n/internal/request';
import type { RequestConditions } from '../condition-store/AsyncLocalConditionStore';
import { getLocaleFromPath } from './localeRouting';

export const localeCookieOptions = {
  path: '/',
  sameSite: 'lax' as const,
  maxAge: 60 * 60 * 24 * 365,
};

const noLocaleCandidatesWarning = createDiagnosticMessage({
  source: 'gt-tanstack-start',
  severity: 'Warning',
  whatHappened: 'No locale preference was found for the current request',
  reassurance: 'GT will use the configured default locale',
  why: 'neither the locale cookie nor the Accept-Language header supplied a supported locale candidate',
});

export function resolveRequestConditions(
  request: Request,
  localeRouting: boolean
): RequestConditions {
  const localeCookieName = getI18nConfig().getLocaleCookieName();
  const pathLocale = localeRouting
    ? getLocaleFromPath(new URL(request.url).pathname)
    : undefined;
  const locale =
    pathLocale ?? resolvePreferredLocale(request, localeCookieName);

  setCookie(localeCookieName, locale, localeCookieOptions);

  return { locale };
}

function resolvePreferredLocale(
  request: Request,
  localeCookieName: string
): ConfiguredLocale {
  const localeCandidates: string[] = [];
  const cookieLocale = getCookieValue(
    request.headers.get('cookie'),
    localeCookieName
  );
  if (cookieLocale) localeCandidates.push(cookieLocale);
  localeCandidates.push(
    ...parseAcceptLanguage(request.headers.get('accept-language'))
  );

  if (localeCandidates.length === 0) {
    console.warn(noLocaleCandidatesWarning);
  }

  return getI18nConfig().resolveSupportedLocale(localeCandidates);
}
