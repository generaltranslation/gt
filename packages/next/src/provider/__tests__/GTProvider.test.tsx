import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockGetI18nConfig,
  mockGetLocale,
  mockLoadTranslations,
  mockClientGTProvider,
  mockClientGTSegment,
} = vi.hoisted(() => ({
  mockGetI18nConfig: vi.fn(),
  mockGetLocale: vi.fn(),
  mockLoadTranslations: vi.fn(),
  mockClientGTProvider: vi.fn(),
  mockClientGTSegment: vi.fn(),
}));

vi.mock('gt-i18n/internal', () => ({
  getI18nConfig: mockGetI18nConfig,
}));

vi.mock('../../request/getLocale', () => ({
  getLocale: mockGetLocale,
}));

vi.mock('../../setup/ServerI18nCache', () => ({
  getServerI18nCache: vi.fn(),
}));

vi.mock('@generaltranslation/react-core/pure', () => ({
  getReactI18nCache: () => ({
    loadTranslations: mockLoadTranslations,
  }),
}));

vi.mock('../../utils/client-boundary', () => ({
  Client_GTProvider: mockClientGTProvider,
  Client_GTSegment: mockClientGTSegment,
}));

describe('GTProvider', () => {
  afterEach(() => vi.unstubAllEnvs());
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetLocale.mockResolvedValue('fr');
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
    expect(React.isValidElement(element)).toBe(true);
    expect(element).toMatchObject({
      type: mockClientGTProvider,
      props: {
        children: 'content',
        locale: 'fr',
        translations: {
          fr: {
            hash: 'Salut',
          },
        },
      },
    });
  });

  it('sends client components no translations with disableProviderStreaming', async () => {
    const { GTProvider } = await import('../GTProvider');

    const element = await GTProvider({
      children: 'content',
      disableProviderStreaming: true,
    });

    expect(mockLoadTranslations).not.toHaveBeenCalled();
    expect(element.props).toMatchObject({
      locale: 'fr',
      translations: { fr: {} },
    });
  });

  it('keeps the locale and children without a cache lookup for a bare segment', async () => {
    const { GTSegment } = await import('../GTSegment');
    const { getServerI18nCache } = await import('../../setup/ServerI18nCache');

    const element = await GTSegment({ children: 'content' });

    expect(getServerI18nCache).not.toHaveBeenCalled();
    expect(element.props).toEqual({
      children: 'content',
      locale: 'fr',
      translations: {},
    });
  });

  it.each([undefined, 'HOISTED'])(
    'keeps explicit translations with segment ID %s',
    async (_experimentalSegmentId) => {
      const { GTSegment } = await import('../GTSegment');

      const element = await GTSegment({
        _experimentalSegmentId,
        children: 'content',
        translations: { hash: 'Salut' },
      });

      expect(element).toMatchObject({
        type: mockClientGTSegment,
        props: {
          children: 'content',
          locale: 'fr',
          translations: { hash: 'Salut' },
        },
      });
    }
  );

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

    const { GTProvider } = await import('../GTProvider');

    const element = await GTProvider({
      children: 'content',
    });

    expect(mockGetLocale).toHaveBeenCalled();
    expect(mockLoadTranslations).not.toHaveBeenCalled();
    expect(React.isValidElement(element)).toBe(true);
    expect(element).toMatchObject({
      type: mockClientGTProvider,
      props: {
        locale: 'en',
        translations: {
          en: {},
        },
      },
    });
  });
});
