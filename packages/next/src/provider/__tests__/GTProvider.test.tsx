import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockGetI18nConfig,
  mockGetLocale,
  mockLoadTranslations,
  mockGetLookupTranslation,
  mockClientGTProvider,
  mockClientGTSegment,
} = vi.hoisted(() => ({
  mockGetI18nConfig: vi.fn(),
  mockGetLocale: vi.fn(),
  mockLoadTranslations: vi.fn(),
  mockGetLookupTranslation: vi.fn(),
  mockClientGTProvider: vi.fn(),
  mockClientGTSegment: vi.fn(),
}));

vi.mock('../gt-segment-catalogs', () => ({
  segmentCatalogs: { route: ['orders', 'missing'], sibling: ['invoices'] },
}));

vi.mock('gt-i18n/internal', () => ({
  getI18nConfig: mockGetI18nConfig,
}));

vi.mock('../../request/getLocale', () => ({
  getLocale: mockGetLocale,
}));

vi.mock('@generaltranslation/react-core/pure', () => ({
  getReactI18nCache: () => ({
    loadTranslations: mockLoadTranslations,
    getLookupTranslation: mockGetLookupTranslation,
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
    mockGetLookupTranslation.mockResolvedValue(() => undefined);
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

  it('renders the client GTSegment with the request locale', async () => {
    const { GTSegment } = await import('../GTSegment');

    const element = await GTSegment({
      children: 'content',
      translations: { hash: 'Salut' },
    });

    expect(mockLoadTranslations).not.toHaveBeenCalled();
    expect(element).toMatchObject({
      type: mockClientGTSegment,
      props: {
        children: 'content',
        locale: 'fr',
        translations: { hash: 'Salut' },
      },
    });
  });

  it('keeps unassigned keys at the root and sends only available route keys to children', async () => {
    const { GTSegment } = await import('../GTSegment');
    const catalog = Object.freeze({
      orders: 'Commandes',
      invoices: 'Factures',
      extra: 'Nouveau',
    });
    mockLoadTranslations.mockResolvedValue(catalog);
    mockGetLookupTranslation.mockResolvedValue(
      (_: unknown, { $_hash }: { $_hash: keyof typeof catalog }) =>
        catalog[$_hash]
    );
    const root = await GTSegment({ experimentalScope: 'root' });
    const route = await GTSegment({ experimentalScope: 'route' });
    expect(root.props.translations).toEqual({ extra: 'Nouveau' });
    expect(route.props.translations).toStrictEqual({ orders: 'Commandes' });
    expect(mockLoadTranslations).toHaveBeenCalledTimes(1);
    expect(mockGetLookupTranslation).toHaveBeenCalledWith('fr');
  });

  it.each(['root', 'route'] as const)(
    'preserves the %s boundary when the locale or catalog is empty',
    async (experimentalScope) => {
      const { GTSegment } = await import('../GTSegment');
      mockGetLocale.mockResolvedValue('en');
      mockGetI18nConfig.mockReturnValue({ requiresTranslation: () => false });
      const props = { experimentalScope, children: 'form' };
      expect(await GTSegment(props)).toMatchObject({
        type: mockClientGTSegment,
        props: { locale: 'en', translations: {}, children: 'form' },
      });
      expect(mockLoadTranslations).not.toHaveBeenCalled();
      expect(mockGetLookupTranslation).not.toHaveBeenCalled();
      mockGetLocale.mockResolvedValue('fr');
      mockGetI18nConfig.mockReturnValue({ requiresTranslation: () => true });
      mockLoadTranslations.mockResolvedValue({});
      expect(await GTSegment(props)).toMatchObject({
        type: mockClientGTSegment,
        props: { locale: 'fr', translations: {}, children: 'form' },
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
