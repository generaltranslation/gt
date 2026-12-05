import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockGetI18nConfig,
  mockGetEnableI18n,
  mockGetLocale,
  mockGetRegion,
  mockLoadTranslations,
  mockEnsureTranslations,
  mockGetCacheExpiryTime,
  mockClientGTProvider,
} = vi.hoisted(() => ({
  mockGetI18nConfig: vi.fn(),
  mockGetEnableI18n: vi.fn(),
  mockGetLocale: vi.fn(),
  mockGetRegion: vi.fn(),
  mockLoadTranslations: vi.fn(),
  mockEnsureTranslations: vi.fn(),
  mockGetCacheExpiryTime: vi.fn(),
  mockClientGTProvider: vi.fn(),
}));

vi.mock('gt-i18n/internal', () => ({
  getI18nConfig: mockGetI18nConfig,
}));

vi.mock('../../request/getLocale', () => ({
  getLocale: mockGetLocale,
}));

vi.mock('../../request/getEnableI18n', () => ({
  getEnableI18n: mockGetEnableI18n,
}));

vi.mock('../../request/getRegion', () => ({
  getRegion: mockGetRegion,
}));

vi.mock('@generaltranslation/react-core/pure', () => ({
  getReactI18nCache: () => ({
    loadTranslations: mockLoadTranslations,
    ensureTranslations: mockEnsureTranslations,
    getCacheExpiryTime: mockGetCacheExpiryTime,
  }),
}));

vi.mock('../../utils/client-boundary', () => ({
  Client_GTProvider: mockClientGTProvider,
}));

describe('GTProvider', () => {
  afterEach(() => vi.unstubAllEnvs());
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetLocale.mockResolvedValue('fr');
    mockGetRegion.mockResolvedValue(undefined);
    mockGetEnableI18n.mockResolvedValue(true);
    mockLoadTranslations.mockResolvedValue({
      hash: 'Salut',
    });
    mockGetI18nConfig.mockReturnValue({
      requiresTranslation: vi.fn().mockReturnValue(true),
    });
  });

  it('passes locale-scoped snapshots to gt-react GTProvider', async () => {
    const { GTProvider } = await import('../GTProvider');

    const element = await GTProvider({ children: 'content' });

    expect(mockGetLocale).toHaveBeenCalled();
    expect(mockGetRegion).toHaveBeenCalled();
    expect(React.isValidElement(element)).toBe(true);
    expect(element).toMatchObject({
      type: mockClientGTProvider,
      props: {
        children: 'content',
        enableI18n: true,
        locale: 'fr',
        region: undefined,
        translations: {
          fr: {
            hash: 'Salut',
          },
        },
      },
    });
  });

  it.each([
    ['true', true],
    ['false', false],
    [undefined, false],
  ])(
    'passes build-time locale refresh support %s as boolean %s',
    async (value, expected) => {
      vi.stubEnv(
        '_GENERALTRANSLATION_LOCALE_REFRESH_SUPPORTED',
        value as string | undefined
      );
      const { GTProvider } = await import('../GTProvider');
      const element = await GTProvider({ children: 'content' });
      expect(element.props.supportsLocaleRefresh).toBe(expected);
    }
  );

  it('uses the request locale and skips cached translations when translation is not required', async () => {
    const config = {
      requiresTranslation: vi.fn().mockReturnValue(false),
    };
    mockGetI18nConfig.mockReturnValue(config);
    mockGetLocale.mockResolvedValue('en');
    mockGetRegion.mockResolvedValue('US');
    mockGetEnableI18n.mockResolvedValue(false);

    const { GTProvider } = await import('../GTProvider');

    const element = await GTProvider({
      children: 'content',
    });

    expect(mockGetLocale).toHaveBeenCalled();
    expect(mockGetRegion).toHaveBeenCalled();
    expect(mockLoadTranslations).not.toHaveBeenCalled();
    expect(React.isValidElement(element)).toBe(true);
    expect(element).toMatchObject({
      type: mockClientGTProvider,
      props: {
        enableI18n: false,
        locale: 'en',
        region: 'US',
        translations: {
          en: {},
        },
      },
    });
  });

  it.each([
    {
      name: 'loads',
      required: true,
      load: () => Promise.resolve(),
      ensured: 1,
    },
    {
      name: 'swallows a failed load of',
      required: true,
      load: () => Promise.reject(new Error('offline')),
      ensured: 1,
    },
    {
      name: 'skips',
      required: false,
      load: () => Promise.resolve(),
      ensured: 0,
    },
    {
      name: 'does not warm',
      required: true,
      load: () => Promise.resolve(),
      ensured: 0,
      // Cache Components keeps nothing, so a warmed catalog would be loaded again.
      expiry: 0,
    },
  ])(
    '$name the cache without passing translations when they go in the HTML',
    async ({ required, load, ensured, expiry = null }) => {
      vi.stubEnv('_GENERALTRANSLATION_TRANSLATIONS_IN_HTML', 'true');
      mockGetCacheExpiryTime.mockReturnValue(expiry);
      mockGetI18nConfig.mockReturnValue({
        requiresTranslation: vi.fn().mockReturnValue(required),
      });
      mockEnsureTranslations.mockImplementation(load);
      const { GTProvider } = await import('../GTProvider');

      const element = await GTProvider({ children: 'content' });

      expect(mockEnsureTranslations).toHaveBeenCalledTimes(ensured);
      expect(mockLoadTranslations).not.toHaveBeenCalled();
      expect(element.props).toEqual({
        children: 'content',
        supportsLocaleRefresh: false,
        locale: 'fr',
        region: undefined,
        enableI18n: true,
      });
    }
  );
});
