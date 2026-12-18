import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeI18nConfig } from '@generaltranslation/react-core/pure';
import { createOrUpdateBrowserConditionStore } from '../createBrowserConditionStore';
import { getCookieValue, setCookieValue } from '../cookies';

let jar: Record<string, string>;
let reads: number;

beforeEach(async () => {
  // Ends the task of the previous test.
  await Promise.resolve();
  jar = {};
  reads = 0;
  vi.stubGlobal('document', {
    get cookie() {
      reads++;
      return Object.entries(jar)
        .map(([name, value]) => `${name}=${value}`)
        .join('; ');
    },
    set cookie(cookie: string) {
      const [name, value] = cookie.split(';')[0].split('=');
      jar[name] = value;
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, '__generaltranslation');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps the path locale and reload target when cookie access is denied', async () => {
  vi.stubGlobal('document', {
    get cookie(): string {
      throw new DOMException('Blocked', 'SecurityError');
    },
    set cookie(_value: string) {
      throw new DOMException('Blocked', 'SecurityError');
    },
  });
  vi.stubGlobal('navigator', { languages: ['en'] });
  const config = initializeI18nConfig({
    defaultLocale: 'en',
    locales: ['fr', 'es'],
  });
  const reload = vi.fn();
  const store = createOrUpdateBrowserConditionStore({
    locale: 'fr',
    _reload: reload,
  });

  await Promise.resolve();
  expect(store.getLocale()).toBe('fr');
  store.setLocale(config.resolveSupportedLocale('es'));
  expect(reload).toHaveBeenCalledWith({ locale: 'es' });
});

it('follows later cookie changes after a silently ignored write', async () => {
  const config = initializeI18nConfig({
    defaultLocale: 'en',
    locales: ['fr', 'es'],
  });
  const cookieName = config.getLocaleCookieName();
  jar[cookieName] = 'en';
  vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {});
  vi.stubGlobal('navigator', { languages: ['es'] });
  const store = createOrUpdateBrowserConditionStore({ locale: 'fr' });
  expect(store.getLocale()).toBe('fr');

  delete jar[cookieName];
  await Promise.resolve();
  expect(store.getLocale()).toBe('es');
  jar[cookieName] = 'en';
  await Promise.resolve();
  expect(store.getLocale()).toBe('en');
});

describe('getCookieValue', () => {
  it('reads a cookie once per task', async () => {
    jar.locale = 'fr';

    expect(getCookieValue({ cookieName: 'locale' })).toBe('fr');
    expect(getCookieValue({ cookieName: 'locale' })).toBe('fr');
    expect(reads).toBe(1);

    // Another tab or a server response changes the cookie between tasks.
    jar.locale = 'es';
    await Promise.resolve();
    expect(getCookieValue({ cookieName: 'locale' })).toBe('es');
    expect(reads).toBe(2);
  });

  it('reads a cookie again in the next task without queueMicrotask', async () => {
    // Old browsers have none, and fake timers replace it.
    vi.stubGlobal('queueMicrotask', undefined);
    jar.locale = 'fr';
    expect(getCookieValue({ cookieName: 'locale' })).toBe('fr');

    jar.locale = 'es';
    await Promise.resolve();
    expect(getCookieValue({ cookieName: 'locale' })).toBe('es');
  });

  it('reads a cookie it wrote in the same task', () => {
    jar.locale = 'fr';
    expect(getCookieValue({ cookieName: 'locale' })).toBe('fr');

    setCookieValue({ cookieName: 'locale', value: 'es' });

    expect(getCookieValue({ cookieName: 'locale' })).toBe('es');
  });
});
