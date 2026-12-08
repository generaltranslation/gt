import { describe, expect, it, vi } from 'vitest';
import { initializeI18nConfig } from '@generaltranslation/react-core/pure';
import { getRequest, setCookie } from '@tanstack/react-start/server';
import { AsyncLocalConditionStore } from '../AsyncLocalConditionStore';

vi.mock('@tanstack/react-start/server', () => ({
  setCookie: vi.fn(),
  getRequest: vi.fn(() => {
    throw new Error('No StartEvent found in AsyncLocalStorage.');
  }),
}));

const config = {
  defaultLocale: 'en',
  locales: ['en', 'fr', 'es'],
};

initializeI18nConfig(config);

function createRequest({
  locale,
  pathname = '/',
}: {
  locale: string;
  pathname?: string;
}) {
  return new Request(`https://example.com${pathname}`, {
    headers: { cookie: `generaltranslation.locale=${locale}` },
  });
}

describe('AsyncLocalConditionStore', () => {
  it('reports whether its config enables locale routing', () => {
    expect(
      new AsyncLocalConditionStore({
        ...config,
        localeRouting: true,
      }).isLocaleRoutingEnabled()
    ).toBe(true);
    expect(new AsyncLocalConditionStore(config).isLocaleRoutingEnabled()).toBe(
      false
    );
  });

  it('prioritizes a path locale when locale routing is enabled', () => {
    const conditionStore = new AsyncLocalConditionStore({
      ...config,
      localeRouting: true,
    });
    vi.mocked(getRequest).mockReturnValueOnce(
      createRequest({ locale: 'es', pathname: '/fr/about' })
    );

    expect(conditionStore.getLocale()).toBe('fr');
  });

  it('ignores path locales when locale routing is disabled', () => {
    const conditionStore = new AsyncLocalConditionStore(config);
    vi.mocked(getRequest).mockReturnValueOnce(
      createRequest({ locale: 'es', pathname: '/fr/about' })
    );

    expect(conditionStore.getLocale()).toBe('es');
  });

  it('resolves conditions once per Start request', () => {
    const conditionStore = new AsyncLocalConditionStore(config);
    const request = createRequest({ locale: 'fr' });
    vi.mocked(getRequest).mockReturnValue(request);
    vi.mocked(setCookie).mockClear();

    expect(conditionStore.getLocale()).toBe('fr');
    expect(setCookie).toHaveBeenCalledTimes(1);

    vi.mocked(getRequest).mockReset();
  });

  it('resolves each Start request to its own conditions', () => {
    const conditionStore = new AsyncLocalConditionStore(config);
    const frenchRequest = createRequest({ locale: 'fr' });
    const spanishRequest = createRequest({ locale: 'es' });
    vi.mocked(setCookie).mockClear();

    vi.mocked(getRequest).mockReturnValue(frenchRequest);
    expect(conditionStore.getLocale()).toBe('fr');
    vi.mocked(getRequest).mockReturnValue(spanishRequest);
    expect(conditionStore.getLocale()).toBe('es');
    vi.mocked(getRequest).mockReturnValue(frenchRequest);
    expect(conditionStore.getLocale()).toBe('fr');

    // Repeated reads reuse each request's resolved conditions.
    expect(setCookie).toHaveBeenCalledTimes(2);

    vi.mocked(getRequest).mockReset();
  });

  it('retries the Start request after a failed lookup', () => {
    const conditionStore = new AsyncLocalConditionStore(config);
    vi.mocked(getRequest).mockImplementationOnce(() => {
      throw new Error('No StartEvent found in AsyncLocalStorage.');
    });

    expect(() => conditionStore.getLocale()).toThrow(
      /^gt-tanstack-start Error: Cannot read GT request state outside a request scope/
    );

    vi.mocked(getRequest).mockReturnValueOnce(createRequest({ locale: 'es' }));
    expect(conditionStore.getLocale()).toBe('es');

    vi.mocked(getRequest).mockReset();
  });

  it('throws when conditions are read outside a request scope', () => {
    vi.mocked(getRequest).mockImplementation(() => {
      throw new Error('No StartEvent found in AsyncLocalStorage.');
    });
    const conditionStore = new AsyncLocalConditionStore(config);

    expect(() => conditionStore.getLocale()).toThrow(
      'Cannot read GT request state outside a request scope'
    );
  });
});
