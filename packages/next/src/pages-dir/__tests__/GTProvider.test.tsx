import type { ReactElement } from 'react';
import type { SharedGTProviderProps } from 'gt-react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockBrowserGTProvider, mockRouter } = vi.hoisted(() => ({
  mockBrowserGTProvider: vi.fn(),
  mockRouter: {
    router: {} as object | null,
    locale: 'fr',
    pathname: '/posts/[slug]',
    query: { slug: 'hello', tab: 'comments' },
    asPath: '/posts/hello?tab=comments',
    push: vi.fn(),
  },
}));

vi.mock('gt-react', () => ({ GTProvider: mockBrowserGTProvider }));
vi.mock('next/router', () => ({ default: mockRouter }));

type Reload = NonNullable<SharedGTProviderProps['_reload']>;

async function loadGTProvider(nextI18nRouting: 'true' | 'false') {
  vi.stubEnv('_GENERALTRANSLATION_NEXT_I18N_ROUTING', nextI18nRouting);
  return (await import('../GTProvider')).GTProvider;
}

async function renderReload(_reload?: Reload) {
  const GTProvider = (await loadGTProvider('true')) as unknown as (
    props: Pick<SharedGTProviderProps, 'locale' | '_reload'>
  ) => ReactElement<{ _reload: Reload }>;
  const element = GTProvider({ locale: 'fr', _reload });
  expect(element.type).toBe(mockBrowserGTProvider);
  return element.props._reload;
}

describe('Pages Router GTProvider', () => {
  const reload = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubGlobal('location', { reload });
    mockRouter.router = {};
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('is gt-react GTProvider without Next.js i18n routing', async () => {
    expect(await loadGTProvider('false')).toBe(mockBrowserGTProvider);
  });

  it('navigates to the selected locale with Next.js i18n routing', async () => {
    const reloadConditions = await renderReload();

    reloadConditions({ locale: 'en', enableI18n: true });

    expect(mockRouter.push).toHaveBeenCalledExactlyOnceWith(
      {
        pathname: '/posts/[slug]',
        query: { slug: 'hello', tab: 'comments' },
      },
      '/posts/hello?tab=comments',
      { locale: 'en' }
    );
    expect(reload).not.toHaveBeenCalled();
  });

  it('reloads when the locale does not change', async () => {
    const reloadConditions = await renderReload();

    reloadConditions({ locale: 'fr', region: 'CA', enableI18n: true });

    expect(reload).toHaveBeenCalledOnce();
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('reloads on an App Router route, where no Pages Router is mounted', async () => {
    mockRouter.router = null;
    const reloadConditions = await renderReload();

    reloadConditions({ locale: 'en' });

    expect(reload).toHaveBeenCalledOnce();
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it("keeps the application's own _reload", async () => {
    const own = vi.fn();
    const reloadConditions = await renderReload(own);

    reloadConditions({ locale: 'en' });

    expect(own).toHaveBeenCalledExactlyOnceWith({ locale: 'en' });
    expect(mockRouter.push).not.toHaveBeenCalled();
  });
});
