import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultLocaleCookieName as defaultLocaleStoreKey } from '@generaltranslation/web/cookies';
import { initializeGT } from '../../setup/initializeGT';
import { getLocale } from '../getLocale';

const nativeStore = vi.hoisted(() => new Map<string, string>());

vi.mock('../getNativeLocales', () => ({
  getNativeLocales: () => ['es'],
}));

vi.mock('../nativeStore', () => ({
  nativeStoreGet: (key: string) => nativeStore.get(key) ?? null,
  nativeStoreSet: (key: string, value: string) => nativeStore.set(key, value),
}));

describe('getLocale', () => {
  const setUp = () =>
    initializeGT({ defaultLocale: 'en', locales: ['en', 'es', 'fr'] });

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    nativeStore.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads the locale of the store, which starts from the saved one, then the device’s languages', () => {
    setUp();
    expect(getLocale()).toBe('es');

    nativeStore.set(defaultLocaleStoreKey, 'fr');
    expect(getLocale()).toBe('es');
    setUp();
    expect(getLocale()).toBe('fr');
  });

  it('reads what is saved under a key it is given, then the device’s languages', () => {
    setUp();
    nativeStore.set('profile', 'fr');

    expect(getLocale({ localeStoreKey: 'profile' })).toBe('fr');
    expect(getLocale({ localeStoreKey: 'other' })).toBe('es');
  });
});
