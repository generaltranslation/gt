'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { cookiesEnabled } from '../utils/cookies';

const CookieContext = createContext(true);

export function useCookiesEnabled() {
  return useContext(CookieContext) && cookiesEnabled();
}

/** Wrap GTProvider to control GT cookie access in the browser, independently of middleware. */
export function GTCookies({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  const allowed = useCookiesEnabled();
  return (
    <CookieContext.Provider value={allowed && enabled === true}>
      {children}
    </CookieContext.Provider>
  );
}
