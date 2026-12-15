import React from 'react';
import type { Client_TranslationsSeed } from '../../utils/client-seed-boundary';
import {
  afterEach,
  assert,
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

  it.each(['route', 'root'] as const)(
    'requires the segments setting for the %s scope even in the boolean splitting mode',
    async (experimentalScope) => {
      vi.stubEnv('_GENERALTRANSLATION_SPLIT_TRANSLATIONS', 'true');
      const { GTSegment } = await import('../GTSegment');
      await expect(GTSegment({ experimentalScope })).rejects.toThrow(
        "experimentalSplitTranslations to 'segments'"
      );
      expect(mockGetLocale).not.toHaveBeenCalled();
    }
  );

  it('keeps the full catalog on a handwritten root when placement is unavailable', async () => {
    vi.stubEnv('_GENERALTRANSLATION_EXPLICIT_SEGMENTS', 'true');
    const { GTProvider } = await import('../GTProvider');
    const { GTSegment } = await import('../GTSegment');
    const element = await GTProvider({
      disableProviderStreaming: true,
      children: <GTSegment experimentalScope='root'>content</GTSegment>,
    });
    expect(element.props).toMatchObject({
      translations: { fr: {} },
      children: {
        type: mockClientGTSegment,
        props: {
          children: 'content',
          locale: 'fr',
          translations: { hash: 'Salut' },
        },
      },
    });
    expect(mockLoadTranslations.mock.calls).toEqual([['fr']]);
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
  function seedProps(node: React.ReactNode) {
    assert(
      React.isValidElement<
        React.ComponentProps<typeof Client_TranslationsSeed>
      >(node)
    );
    expect(node.type).toBe(mockClientTranslationsSeed);
    return node.props;
  }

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

  describe('handwritten segments', () => {
    const route = {
      experimentalScope: 'route',
      id: 'gt-next-page:app/orders/page',
      file: 'app/orders/page',
      children: 'orders',
    } as const;

    beforeEach(() => {
      vi.stubEnv('_GENERALTRANSLATION_EXPLICIT_SEGMENTS', 'true');
      vi.stubEnv('_GENERALTRANSLATION_SPLIT_TRANSLATIONS', 'true');
    });
    afterEach(() => vi.unstubAllEnvs());

    it('sends the same remaining keys once through either root and keeps the route seed separate', async () => {
      const { GTProvider } = await import('../GTProvider');
      const { GTSegment } = await import('../GTSegment');
      const marked = <GTSegment {...route} />;
      const ordinary = await GTProvider({ children: marked });
      const paired = await GTProvider({
        disableProviderStreaming: true,
        children: <GTSegment experimentalScope='root'>{marked}</GTSegment>,
      });
      const remaining = { '2222222222222222': 'Racine' };
      expect(ordinary.props.translations).toEqual({ fr: remaining });
      expect(ordinary.props.children).toBe(marked);
      expect(paired.props.translations).toEqual({ fr: {} });
      expect(paired.props.children).toMatchObject({
        type: mockClientGTSegment,
        props: { locale: 'fr', children: marked, translations: remaining },
      });
      expect(mockLoadTranslations.mock.calls).toEqual([['fr'], ['fr']]);
      const page = seedProps(await GTSegment(route));
      expect(page.children).toBe('orders');
      expect(await page.seed).toEqual({
        locale: 'fr',
        translations: {
          '4444444444444444': 'Commandes',
          '5555555555555555': 'Commandes aussi',
        },
      });
      expect(mockGetLookupTranslation.mock.calls).toEqual([['fr']]);
    });

    it('warns once for an unsupported route and stays quiet in development and for an empty placement', async () => {
      const { GTSegment } = await import('../GTSegment');
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      onTestFinished(() => warn.mockRestore());
      const unmarked = { experimentalScope: 'route' } as const;
      vi.stubEnv('NODE_ENV', 'development');
      await GTSegment(unmarked);
      vi.stubEnv('NODE_ENV', 'production');
      const emptyRoute = { ...route, id: 'gt-next-page:app/empty/page' };
      await GTSegment(emptyRoute);
      expect(warn).not.toHaveBeenCalled();
      await GTSegment(unmarked);
      await GTSegment(unmarked);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('no compiler marker')
      );
    });

    it('inherits without reading the request when the route has no verified placement', async () => {
      const { GTSegment } = await import('../GTSegment');
      for (const props of [
        { experimentalScope: 'route', children: 'orders' } as const,
        { ...route, file: undefined },
        { ...route, id: 'gt-next-page:app/missing/page' },
      ]) {
        expect(await GTSegment(props)).toBe('orders');
      }
      expect(mockGetLocale).not.toHaveBeenCalled();
      expect(mockGetLookupTranslation).not.toHaveBeenCalled();
      expect(mockLoadTranslations).not.toHaveBeenCalled();
    });

    it('keeps both boundaries on locale changes and empty catalogs', async () => {
      const { GTProvider } = await import('../GTProvider');
      const { GTSegment } = await import('../GTSegment');
      const root = <GTSegment experimentalScope='root'>content</GTSegment>;
      for (const locale of ['fr', 'en', 'ja']) {
        mockGetLocale.mockResolvedValue(locale);
        mockGetI18nConfig.mockReturnValue({
          requiresTranslation: () => locale !== 'en',
        });
        if (locale === 'ja') {
          mockLoadTranslations.mockResolvedValue({});
          mockGetLookupTranslation.mockResolvedValue(
            (source: unknown) => source
          );
        }
        const provider = await GTProvider({
          children: root,
          disableProviderStreaming: true,
        });
        expect(provider.props.children).toMatchObject({
          type: mockClientGTSegment,
          props: {
            locale,
            children: 'content',
            translations:
              locale === 'fr' ? { '2222222222222222': 'Racine' } : {},
          },
        });
        const seed = await seedProps(await GTSegment(route)).seed;
        expect(seed.locale).toBe(locale);
        if (locale !== 'fr') expect(seed.translations).toEqual({});
      }
      expect(mockLoadTranslations.mock.calls).toEqual([['fr'], ['ja']]);
      expect(mockGetLookupTranslation.mock.calls).toEqual([['fr'], ['ja']]);
    });

    it('requires exactly one direct root segment under a disabled provider', async () => {
      const { GTProvider } = await import('../GTProvider');
      const { GTSegment } = await import('../GTSegment');
      const root = <GTSegment experimentalScope='root'>content</GTSegment>;
      const Other = (_props: { experimentalScope: string }) => null;
      for (const children of [
        undefined,
        [root, root],
        <div>{root}</div>,
        <Other experimentalScope='root' />,
        <GTSegment experimentalScope='route' />,
        <GTSegment translations={{}} />,
      ]) {
        await expect(
          GTProvider({ children, disableProviderStreaming: true })
        ).rejects.toThrow('single direct');
      }
      await expect(GTProvider({ children: root })).rejects.toThrow(
        'single direct'
      );
      await expect(GTSegment({ experimentalScope: 'root' })).rejects.toThrow(
        'single direct'
      );
      expect(mockLoadTranslations).not.toHaveBeenCalled();
    });

    it('honors an explicit catalog and rejects invalid JavaScript props even on a paired root', async () => {
      const { GTSegment } = await import('../GTSegment');
      const { GTProvider } = await import('../GTProvider');
      const translations = { '4444444444444444': 'Manuel' };
      const manual = await GTSegment({ translations, children: 'content' });
      expect(manual).toMatchObject({
        type: mockClientGTSegment,
        props: { locale: 'fr', translations, children: 'content' },
      });
      for (const props of [
        {},
        { experimentalScope: 'unknown' },
        { ...route, translations },
      ]) {
        // @ts-expect-error JavaScript can bypass the mutually exclusive prop types.
        await expect(GTSegment(props)).rejects.toThrow(
          'exactly one translation source'
        );
      }
      const both = { experimentalScope: 'root', translations } as const;
      // @ts-expect-error A root marker and a catalog are mutually exclusive.
      const mixed = <GTSegment {...both} />;
      await expect(
        GTProvider({ children: mixed, disableProviderStreaming: true })
      ).rejects.toThrow('exactly one translation source');
      expect(mockLoadTranslations).not.toHaveBeenCalled();
      expect(mockGetLookupTranslation).not.toHaveBeenCalled();
    });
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

    const page = seedProps(element);
    expect(page.children).toBe('page');
    expect(await page.seed).toEqual({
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

    expect(seedProps(element).seed).toBeInstanceOf(Promise);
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
    await seedProps(render()).seed;
    mockGetLocale.mockResolvedValue('en');
    mockGetI18nConfig.mockReturnValue({
      requiresTranslation: vi.fn().mockReturnValue(false),
    });

    const untranslated = seedProps(render());
    expect(untranslated.children).toBe('page');
    expect(await untranslated.seed).toEqual({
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

    expect(await seedProps(element).seed).toEqual({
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

    expect((await seedProps(element).seed).translations).toEqual({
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
          (
            await seedProps(PlacedTranslations({ id: `gt-next-page:${page}` }))
              .seed
          ).translations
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
