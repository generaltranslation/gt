import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeI18nConfig } from '@generaltranslation/react-core/pure';
import { useLocale, useSetLocale } from '@generaltranslation/react-core/hooks';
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
      _reload: () => undefined,
    });
    let setLocale!: ReturnType<typeof useSetLocale>;

    function App() {
      setLocale = useSetLocale();
      return <span>{useLocale()}</span>;
    }

    expect(renderToStaticMarkup(<App />)).toBe('<span>fr</span>');
    setLocale('es');
    expect(renderToStaticMarkup(<App />)).toBe('<span>es</span>');
  });

  it('saves the configured locale a requested dialect matches, and reloads on each request', () => {
    const config = initializeI18nConfig(
      { defaultLocale: 'en', locales: ['en', 'fr', 'es'] },
      'SPA'
    );
    const reload = vi.fn();
    createOrUpdateBrowserConditionStore({ locale: 'fr', _reload: reload });
    let setLocale!: ReturnType<typeof useSetLocale>;

    function App() {
      setLocale = useSetLocale();
      return null;
    }

    renderToStaticMarkup(<App />);
    setLocale('es-MX');
    expect(cookieValues.get(config.getLocaleCookieName())).toBe('es');
    setLocale('es');
    expect(cookieValues.get(config.getLocaleCookieName())).toBe('es');
    expect(reload.mock.calls).toEqual([[{ locale: 'es' }], [{ locale: 'es' }]]);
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
