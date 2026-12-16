import { getCookieValue } from './cookies';
import { oncePerTask } from './oncePerTask';

const navigatorLocales = /* @__PURE__ */ oncePerTask<readonly string[]>(
  // oxlint-disable-next-line typescript/no-unnecessary-condition -- Node before 21 has no navigator, which lib.dom declares.
  () => globalThis.navigator?.languages ?? []
);

/** The navigator's locales as this task reads them: one array until they are read again. */
export function getTaskNavigatorLocales(): readonly string[] {
  return navigatorLocales.get();
}

export function readBrowserLocale(localeCookieName: string): string[] {
  const candidates = [];
  // (1) Check cookie

  const cookieLocale = getCookieValue({
    cookieName: localeCookieName,
  });
  if (cookieLocale) candidates.push(cookieLocale);

  // (2) Check navigator locales
  candidates.push(...getTaskNavigatorLocales());

  return candidates;
}
