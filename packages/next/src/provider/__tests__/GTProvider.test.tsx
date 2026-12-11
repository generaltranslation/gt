import React from 'react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';

const {
  mockGetI18nConfig,
  mockGetLocale,
  mockLoadTranslations,
  mockClientGTProvider,
  mockClientTranslationsSeed,
  mockGetLookupTranslation,
  mockPlaceholder,
  mockClientGTSegment,
} = vi.hoisted(() => ({
  mockPlaceholder: {
    filled: '__gt_next_server_only_hashes_q7Zk2W__[]',
    pages: '__gt_next_page_hashes_q7Zk2W__[]',
  },
  mockGetI18nConfig: vi.fn(),
  mockGetLocale: vi.fn(),
  mockLoadTranslations: vi.fn(),
  mockClientGTProvider: vi.fn(),
  mockClientTranslationsSeed: vi.fn(),
  mockGetLookupTranslation: vi.fn(),
  mockClientGTSegment: vi.fn(),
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

vi.mock('../../setup/initGT.server', () => ({
  initializeGTServer: vi.fn(),
}));

vi.mock('../../utils/client-boundary', () => ({
  Client_GTProvider: mockClientGTProvider,
  Client_GTSegment: mockClientGTSegment,
}));

vi.mock('../../utils/client-seed-boundary', () => ({
  Client_TranslationsSeed: mockClientTranslationsSeed,
}));

// The literal as a build with experimentalSplitTranslations leaves it.
vi.mock('../splitTranslationsPlaceholders', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  get SERVER_ONLY_HASHES_PLACEHOLDER() {
    return mockPlaceholder.filled;
  },
  get PAGE_HASHES_PLACEHOLDER() {
    return mockPlaceholder.pages;
  },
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

  it('sends every translation while the build listed no server-only message', async () => {
    mockLoadTranslations.mockResolvedValue({ hash: 'Salut' });
    const { getGTProviderProps } = await import('../GTProvider');

    expect((await getGTProviderProps('fr')).translations).toEqual({
      fr: { hash: 'Salut' },
    });
  });

  it('leaves out the translations of the messages the build listed as server-only', async () => {
    mockPlaceholder.filled =
      '__gt_next_server_only_hashes_q7Zk2W__[1111111111111111,3333333333333333]';
    vi.resetModules();
    onTestFinished(() => {
      mockPlaceholder.filled = '__gt_next_server_only_hashes_q7Zk2W__[]';
      vi.resetModules();
    });
    const catalog = {
      '1111111111111111': 'Serveur',
      '2222222222222222': 'Client',
      '3333333333333333': 'Serveur aussi',
    };
    const loaded = { ...catalog };
    mockLoadTranslations.mockResolvedValue(loaded);
    const { getGTProviderProps } = await import('../GTProvider');

    expect((await getGTProviderProps('fr')).translations).toEqual({
      fr: { '2222222222222222': 'Client' },
    });
    expect(loaded).toEqual(catalog);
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

    expect(element).toMatchObject({
      type: mockClientGTSegment,
      props: {
        children: 'content',
        locale: 'fr',
        translations: { hash: 'Salut' },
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
    const getClientTranslations = vi.fn();
    vi.doMock('../splitTranslations', () => ({ getClientTranslations }));
    vi.resetModules();
    onTestFinished(() => {
      vi.doUnmock('../splitTranslations');
      vi.resetModules();
    });

    const { GTProvider } = await import('../GTProvider');

    const element = await GTProvider({
      children: 'content',
    });

    expect(mockGetLocale).toHaveBeenCalled();
    expect(mockLoadTranslations).not.toHaveBeenCalled();
    expect(getClientTranslations).not.toHaveBeenCalled();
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

describe('split by page', () => {
  const catalog = {
    '1111111111111111': 'Serveur',
    '2222222222222222': 'Racine',
    '4444444444444444': 'Commandes',
    '5555555555555555': 'Commandes aussi',
    '6666666666666666': 'Panier',
  };
  // The lookup of the I18nCache, which reads the catalog without a copy.
  const lookup = (_content: unknown, options: { $_hash: string }) =>
    catalog[options.$_hash as keyof typeof catalog];

  beforeEach(() => {
    vi.clearAllMocks();
    mockPlaceholder.filled =
      '__gt_next_server_only_hashes_q7Zk2W__[1111111111111111]';
    mockPlaceholder.pages =
      '__gt_next_page_hashes_q7Zk2W__[app/%28shop%29/cart/page:6666666666666666;app/orders/page:4444444444444444,5555555555555555,7777777777777777]';
    vi.resetModules();
    mockGetLocale.mockResolvedValue('fr');
    mockLoadTranslations.mockImplementation(async () => ({ ...catalog }));
    mockGetLookupTranslation.mockResolvedValue(lookup);
    mockGetI18nConfig.mockReturnValue({
      requiresTranslation: vi.fn().mockReturnValue(true),
    });
  });
  afterEach(() => {
    mockPlaceholder.filled = '__gt_next_server_only_hashes_q7Zk2W__[]';
    mockPlaceholder.pages = '__gt_next_page_hashes_q7Zk2W__[]';
    vi.resetModules();
  });

  it('seeds a page with the translations the build placed with it, in the one locale it renders', async () => {
    mockGetI18nConfig.mockReturnValue({
      getLocales: () => ['en', 'fr', 'zh'],
      requiresTranslation: vi.fn().mockReturnValue(true),
    });
    const { PlacedTranslations } = await import('../PlacedTranslations');

    const element = PlacedTranslations({
      id: 'gt-next-page:app/orders/page',
      children: 'page',
    });

    expect(element).toMatchObject({
      type: mockClientTranslationsSeed,
      props: { children: 'page' },
    });
    expect(await element.props.seed).toEqual({
      locale: 'fr',
      translations: {
        '4444444444444444': 'Commandes',
        '5555555555555555': 'Commandes aussi',
      },
    });
    expect(mockGetLookupTranslation.mock.calls).toEqual([['fr']]);
    expect(mockLoadTranslations).not.toHaveBeenCalled();
  });

  it('waits for neither the locale nor the catalog, so it blocks no prerender', async () => {
    mockGetLocale.mockReturnValue(new Promise(() => {}));
    const { PlacedTranslations } = await import('../PlacedTranslations');

    const element = PlacedTranslations({
      id: 'gt-next-page:app/orders/page',
      children: 'page',
    });

    expect(element.type).toBe(mockClientTranslationsSeed);
    expect(element.props.seed).toBeInstanceOf(Promise);
  });

  it('renders a page the build placed nothing with alone', async () => {
    const { PlacedTranslations } = await import('../PlacedTranslations');

    expect(
      PlacedTranslations({ id: 'gt-next-page:app/page', children: 'page' })
    ).toBe('page');
    expect(mockGetLookupTranslation).not.toHaveBeenCalled();
  });

  it('seeds a page in a locale that needs no translation, so a locale change keeps it mounted', async () => {
    const { PlacedTranslations } = await import('../PlacedTranslations');
    const render = () =>
      PlacedTranslations({
        id: 'gt-next-page:app/orders/page',
        children: 'page',
      });
    const translated = render();
    await translated.props.seed;
    mockGetLocale.mockResolvedValue('en');
    mockGetI18nConfig.mockReturnValue({
      requiresTranslation: vi.fn().mockReturnValue(false),
    });

    const untranslated = render();

    expect([translated.type, untranslated.type]).toEqual([
      mockClientTranslationsSeed,
      mockClientTranslationsSeed,
    ]);
    expect(untranslated.props.children).toBe('page');
    expect(await untranslated.props.seed).toEqual({
      locale: 'en',
      translations: {},
    });
    expect(mockGetLookupTranslation).toHaveBeenCalledTimes(1);
  });

  it('seeds nothing that a catalog which failed to load resolves to', async () => {
    mockGetLookupTranslation.mockResolvedValue((content: unknown) => content);
    const { PlacedTranslations } = await import('../PlacedTranslations');

    const element = PlacedTranslations({
      id: 'gt-next-page:app/orders/page',
      children: 'page',
    });

    expect(await element.props.seed).toEqual({
      locale: 'fr',
      translations: {},
    });
  });

  it('seeds a translation whose text is its hash', async () => {
    mockGetLookupTranslation.mockResolvedValue(
      (_content: unknown, options: { $_hash: string }) => options.$_hash
    );
    const { PlacedTranslations } = await import('../PlacedTranslations');

    const element = PlacedTranslations({
      id: 'gt-next-page:app/orders/page',
      children: 'page',
    });

    expect((await element.props.seed).translations).toEqual({
      '4444444444444444': '4444444444444444',
      '5555555555555555': '5555555555555555',
      '7777777777777777': '7777777777777777',
    });
  });

  it('sends with the root and the seeds every translation it sent before', async () => {
    const { getGTProviderProps } = await import('../GTProvider');
    const { PlacedTranslations } = await import('../PlacedTranslations');

    const root = (await getGTProviderProps('fr')).translations.fr;
    const seeds = await Promise.all(
      ['app/orders/page', 'app/%28shop%29/cart/page'].map(
        async (page) =>
          (await PlacedTranslations({ id: `gt-next-page:${page}` }).props.seed)
            .translations
      )
    );

    expect(root).toEqual({ '2222222222222222': 'Racine' });
    expect(Object.assign({}, root, ...seeds)).toEqual({
      '2222222222222222': 'Racine',
      '4444444444444444': 'Commandes',
      '5555555555555555': 'Commandes aussi',
      '6666666666666666': 'Panier',
    });
  });

  it('warns once that a GTProvider with disableProviderStreaming sends none of the translations the build left for the root', async () => {
    vi.stubEnv('_GENERALTRANSLATION_SPLIT_TRANSLATIONS', 'true');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    onTestFinished(() => {
      vi.unstubAllEnvs();
      warn.mockRestore();
    });
    const { GTProvider } = await import('../GTProvider');
    const { splitTranslationsProviderStreamingWarning } =
      await import('../../errors/createErrors');

    await GTProvider({ children: 'content' });
    await GTProvider({ children: 'content', disableProviderStreaming: true });
    await GTProvider({ children: 'content', disableProviderStreaming: true });

    expect(warn.mock.calls).toEqual([
      [splitTranslationsProviderStreamingWarning],
    ]);
  });
});

describe('gt-next/internal/_segment in server components', () => {
  it('initializes GT for a page that renders before any other gt-next server entry loads', async () => {
    vi.resetModules();
    const { initializeGTServer } = await import('../../setup/initGT.server');

    await import('../../internal/_segment.rsc');

    expect(initializeGTServer).toHaveBeenCalledTimes(1);
  });
});
