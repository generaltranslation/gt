import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A steerable react-native mock. On web (react-native-web / Expo web) the native
// module is never registered, so TurboModuleRegistry.getEnforcing throws. These
// tests drive Platform.OS and the getEnforcing behavior to cover both platforms.
// The mock functions live in vi.hoisted() so they survive vi.resetModules() and
// stay the same instances the re-imported module receives.
const rn = vi.hoisted(() => ({
  os: 'web' as 'web' | 'ios' | 'android',
  getEnforcing: vi.fn(),
  get: vi.fn(),
}));

vi.mock('react-native', () => ({
  Platform: {
    get OS() {
      return rn.os;
    },
  },
  TurboModuleRegistry: {
    getEnforcing: rn.getEnforcing,
    get: rn.get,
  },
}));

const nativeModuleMissing = () => {
  throw new Error(
    "TurboModuleRegistry.getEnforcing(...): 'GtReactNative' could not be found. " +
      'Verify that a module by this name is registered in the native binary.'
  );
};

describe('NativeGtReactNative resolution', () => {
  beforeEach(() => {
    vi.resetModules();
    rn.getEnforcing.mockReset();
    rn.get.mockReset();
    rn.os = 'web';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('imports on web with GtReactNative null, without calling getEnforcing', async () => {
    rn.os = 'web';
    rn.getEnforcing.mockImplementation(nativeModuleMissing);

    const mod = await import('../specs/NativeGtReactNative');

    expect(mod.GtReactNative).toBeNull();
    expect(rn.getEnforcing).not.toHaveBeenCalled();
  });

  it('resolves the native TurboModule on native platforms', async () => {
    const nativeModule = {
      multiply: () => 6,
      getNativeLocales: () => ['fr'],
      nativeStoreGet: () => null,
      nativeStoreSet: () => {},
    };
    rn.os = 'ios';
    rn.getEnforcing.mockReturnValue(nativeModule);

    const mod = await import('../specs/NativeGtReactNative');

    expect(mod.GtReactNative).toBe(nativeModule);
    expect(rn.getEnforcing).toHaveBeenCalledWith('GtReactNative');
  });

  it('still throws at import on a misconfigured native build (getEnforcing stays enforced)', async () => {
    rn.os = 'android';
    rn.getEnforcing.mockImplementation(nativeModuleMissing);

    await expect(import('../specs/NativeGtReactNative')).rejects.toThrow(
      /could not be found/
    );
  });
});

describe('getNativeLocales on native platforms', () => {
  beforeEach(() => {
    vi.resetModules();
    rn.getEnforcing.mockReset();
  });

  it.each([
    // NSLocale.preferredLanguages
    { os: 'ios' as const, nativeLocales: ['fr-FR', 'en-GB', 'zh-Hans-CN'] },
    // LocaleList.getDefault(), each Locale.toLanguageTag()
    { os: 'android' as const, nativeLocales: ['fr-FR', 'en-GB', 'zh-CN'] },
  ])(
    'returns the languages $os reports, in the order the user set them',
    async ({ os, nativeLocales }) => {
      rn.os = os;
      rn.getEnforcing.mockReturnValue({
        getNativeLocales: () => nativeLocales,
      });

      const { getNativeLocales } = await import('../utils/getNativeLocales');

      expect(getNativeLocales()).toEqual(nativeLocales);
    }
  );
});

describe('native utilities degrade on web without the native module', () => {
  beforeEach(() => {
    vi.resetModules();
    rn.getEnforcing.mockReset();
    rn.get.mockReset();
    rn.os = 'web';
    rn.getEnforcing.mockImplementation(nativeModuleMissing);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('getNativeLocales imports and returns navigator.languages on web', async () => {
    vi.stubGlobal('navigator', {
      languages: ['fr-FR', 'fr'],
      language: 'fr-FR',
    });

    const { getNativeLocales } = await import('../utils/getNativeLocales');

    expect(getNativeLocales()).toEqual(['fr-FR', 'fr']);
  });
});
