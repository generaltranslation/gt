import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockBrowserGTProvider, mockRouter } = vi.hoisted(() => ({
  mockBrowserGTProvider: vi.fn(),
  mockRouter: {
    locale: 'fr',
    pathname: '/posts/[slug]',
    query: { slug: 'hello', tab: 'comments' },
    asPath: '/posts/hello?tab=comments',
    push: vi.fn(),
  },
}));

vi.mock('gt-react', () => ({ GTProvider: mockBrowserGTProvider }));
vi.mock('next/router', () => ({ default: mockRouter }));

type Conditions = { locale: string; region?: string; enableI18n?: boolean };
type ProviderProps = Conditions & { _reload: (conditions: Conditions) => void };

async function loadGTProvider(nextI18nRouting: 'true' | 'false') {
  vi.stubEnv('_GENERALTRANSLATION_NEXT_I18N_ROUTING', nextI18nRouting);
  return (await import('../GTProvider')).GTProvider;
}

async function renderReload() {
  const GTProvider = (await loadGTProvider('true')) as unknown as (
    props: Conditions
  ) => ReactElement<ProviderProps>;
  const element = GTProvider({ locale: 'fr' });
  expect(element.type).toBe(mockBrowserGTProvider);
  return element.props._reload;
}

describe('Pages Router GTProvider', () => {
  const reload = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubGlobal('location', { reload });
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
});
