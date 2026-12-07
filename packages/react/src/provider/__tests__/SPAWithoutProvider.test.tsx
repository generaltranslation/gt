import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeI18nConfig } from '@generaltranslation/react-core/pure';
import {
  useEnableI18n,
  useLocale,
  useSetEnableI18n,
  useSetLocale,
} from '@generaltranslation/react-core/hooks';
import { createOrUpdateBrowserConditionStore } from '../../condition-store/createBrowserConditionStore';

// An in-memory cookie jar stands in for document.cookie, so no DOM is needed.
const cookieValues = vi.hoisted(() => new Map<string, string>());

vi.mock('../../condition-store/cookies', () => ({
  getCookieValue: ({ cookieName }: { cookieName: string }) =>
    cookieValues.get(cookieName),
  setCookieValue: ({
    cookieName,
    value,
  }: {
    cookieName: string;
    value: string;
  }) => cookieValues.set(cookieName, value),
}));

type TestGlobal = typeof globalThis & { __generaltranslation?: unknown };

function resetGTGlobals() {
  Reflect.deleteProperty(globalThis as TestGlobal, '__generaltranslation');
  cookieValues.clear();
}

describe('SPA hooks without a provider', () => {
  beforeEach(resetGTGlobals);
  afterEach(resetGTGlobals);

  it('reads and writes the initialized condition store', () => {
    initializeI18nConfig(
      { defaultLocale: 'en', locales: ['en', 'fr', 'es'] },
      'SPA'
    );
    createOrUpdateBrowserConditionStore({
      locale: 'fr',
      enableI18n: true,
      _reload: () => undefined,
    });
    let setLocale!: ReturnType<typeof useSetLocale>;
    let setEnableI18n!: ReturnType<typeof useSetEnableI18n>;

    function App() {
      setLocale = useSetLocale();
      setEnableI18n = useSetEnableI18n();
      return <span>{`${useLocale()}:${useEnableI18n()}`}</span>;
    }

    expect(renderToStaticMarkup(<App />)).toContain('fr:true');
    setLocale('es');
    setEnableI18n(false);
    expect(renderToStaticMarkup(<App />)).toContain('es:false');
  });

  it('still requires a provider in server-render mode', () => {
    initializeI18nConfig({ defaultLocale: 'en' }, 'server-render');

    function App() {
      return <span>{useLocale()}</span>;
    }

    expect(() => renderToStaticMarkup(<App />)).toThrow(
      'GTContext was accessed outside of a <GTProvider>'
    );
  });
});
