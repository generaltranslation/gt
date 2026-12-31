'use client';

import { createContext, useContext, type Context, type ReactNode } from 'react';
import { createGlobalSingleton } from 'gt-i18n/internal';
import { createGtNextDiagnostic } from '../errors/diagnostics';
import { cookiesEnabled } from '../utils/cookies';

// CommonJS and ESM providers must use the same context, not a shared permission value.
const cookieContext = /* @__PURE__ */ createGlobalSingleton<
  Context<boolean | undefined>
>({
  namespace: 'next',
  key: 'cookieContext',
  source: 'gt-next',
  notInitialized: () =>
    createGtNextDiagnostic({
      severity: 'Error',
      whatHappened: 'The cookie context is not initialized',
    }),
});

function getCookieContext() {
  if (!cookieContext.isInitialized()) {
    cookieContext.set(createContext<boolean | undefined>(undefined));
  }
  return cookieContext.get();
}

export function useCookiePolicy() {
  const policy = useContext(getCookieContext());
  return cookiesEnabled() ? policy : false;
}

/** Wrap GTProvider to control GT cookie access in the browser, independently of middleware. */
export function GTCookies({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  const CookieContext = getCookieContext();
  const parent = useContext(CookieContext);
  return (
    <CookieContext.Provider value={parent !== false && enabled === true}>
      {children}
    </CookieContext.Provider>
  );
}
