'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { cookiesEnabled } from '../utils/cookies';

const CookieContext = createContext<boolean | undefined>(undefined);

export function useCookiePolicy() {
  const policy = useContext(CookieContext);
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
  const parent = useContext(CookieContext);
  return (
    <CookieContext.Provider value={parent !== false && enabled === true}>
      {children}
    </CookieContext.Provider>
  );
}
