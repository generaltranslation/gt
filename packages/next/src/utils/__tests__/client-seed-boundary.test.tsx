// @vitest-environment jsdom
import { Suspense, act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Translations = Record<string, Record<string, string>>;

const mockHasProvider = vi.hoisted(() => vi.fn(() => false));

vi.mock('@generaltranslation/react-core/components', () => ({
  InternalTranslationsSeed: ({
    translations,
    children,
  }: {
    translations: Translations;
    children?: ReactNode;
  }) => <div data-seed={JSON.stringify(translations)}>{children}</div>,
  useHasProvider: mockHasProvider,
  useSeededTranslations: (translations: Translations) => translations,
}));

import {
  Client_TranslationsSeed,
  useSegmentSeeds,
} from '../client-seed-boundary';

function Provider({ translations }: { translations: Translations }) {
  return <p data-provider={JSON.stringify(useSegmentSeeds(translations))} />;
}

/** A promise the test settles, as the locale of a request settles a seed. */
function deferred() {
  let resolve!: (translations: Translations) => void;
  const promise = new Promise<Translations>((settle) => (resolve = settle));
  return { promise, resolve };
}

describe('Client_TranslationsSeed', () => {
  let root: Root;
  let container: HTMLDivElement;
  const attribute = (name: string) =>
    container.querySelector(`[${name}]`)?.getAttribute(name);

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    mockHasProvider.mockReturnValue(false);
    container = document.createElement('div');
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  });

  it('under a provider, waits for its translations and gives them to the components below', async () => {
    mockHasProvider.mockReturnValue(true);
    const seed = deferred();

    await act(async () =>
      root.render(
        <Suspense fallback={<i data-waiting='' />}>
          <Client_TranslationsSeed translations={seed.promise}>
            <b data-child='' />
          </Client_TranslationsSeed>
        </Suspense>
      )
    );
    expect(attribute('data-waiting')).toBe('');
    expect(attribute('data-child')).toBeUndefined();

    await act(async () => seed.resolve({ fr: { page: 'Page' } }));
    expect(attribute('data-seed')).toBe('{"fr":{"page":"Page"}}');
    expect(attribute('data-child')).toBe('');
  });

  it('above every provider, renders what is below without waiting, and the provider below takes its translations', async () => {
    const layout = deferred();
    const page = deferred();

    await act(async () =>
      root.render(
        <Client_TranslationsSeed translations={layout.promise}>
          <Client_TranslationsSeed translations={page.promise}>
            <b data-shell='' />
            <Suspense fallback={<i data-waiting='' />}>
              <Provider
                translations={{ fr: { root: 'Racine', shared: 'Racine' } }}
              />
            </Suspense>
          </Client_TranslationsSeed>
        </Client_TranslationsSeed>
      )
    );
    expect(attribute('data-shell')).toBe('');
    expect(attribute('data-waiting')).toBe('');

    await act(async () => {
      layout.resolve({ fr: { layout: 'Disposition', shared: 'Disposition' } });
      page.resolve({ fr: { page: 'Page', shared: 'Page' } });
    });
    expect(JSON.parse(attribute('data-provider')!)).toEqual({
      fr: {
        layout: 'Disposition',
        page: 'Page',
        root: 'Racine',
        shared: 'Racine',
      },
    });
  });

  it('gives a provider with no seed above it its own translations, unchanged', async () => {
    const translations = { fr: { root: 'Racine' } };
    let received: Translations | undefined;
    function Probe() {
      received = useSegmentSeeds(translations);
      return null;
    }

    await act(async () => root.render(<Probe />));

    expect(received).toBe(translations);
  });
});
