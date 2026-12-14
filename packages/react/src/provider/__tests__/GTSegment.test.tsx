// @vitest-environment jsdom
import { act, Suspense } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashMessage } from 'gt-i18n/internal';
import { GTSegment } from '../../index.experimental';
import {
  GTProvider,
  initializeGT,
  useGT,
  getReactI18nCache,
} from '../../index.client';
import { ServerGTProvider } from '../ServerGTProvider';

const hash = (source: string) => hashMessage(source, { $format: 'ICU' });

function Messages() {
  const gt = useGT();
  return <span>{[gt('One'), gt('Two'), gt('Three')].join(' ')}</span>;
}

describe('GTSegment', () => {
  beforeEach(() => {
    const registry = Reflect.get(globalThis, '__generaltranslation');
    if (registry) Reflect.deleteProperty(registry, 'i18n');
    initializeGT({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      cacheUrl: null,
    });
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('inherits and overrides translations only within matching segments', () => {
    const html = renderToStaticMarkup(
      <ServerGTProvider
        locale='fr'
        translations={{ fr: { [hash('One')]: 'Un', [hash('Two')]: 'Deux' } }}
      >
        <GTSegment locale='fr' translations={{ [hash('Two')]: 'Deux!' }}>
          <GTSegment locale='fr' translations={{ [hash('Three')]: 'Trois' }}>
            <Messages />
          </GTSegment>
          <GTSegment locale='de' translations={{ [hash('Three')]: 'Drei' }}>
            <Messages />
          </GTSegment>
        </GTSegment>
        <Messages />
      </ServerGTProvider>
    );
    expect(html).toBe(
      '<span>Un Deux! Trois</span><span>Un Deux! Three</span><span>Un Deux Three</span>'
    );
  });

  it('hydrates only the supplied entries even with a warm cache and a late sibling', async () => {
    getReactI18nCache().updateTranslations({ fr: { [hash('One')]: 'Un' } });
    const page = (Provider: typeof GTProvider) => (
      <Provider locale='fr' translations={{ fr: {} }}>
        <GTSegment locale='fr' translations={{ [hash('Two')]: 'Deux' }}>
          <Messages />
        </GTSegment>
        <Suspense fallback={null}>
          <Messages />
        </Suspense>
      </Provider>
    );
    const container = document.createElement('div');
    container.innerHTML = renderToString(page(ServerGTProvider));
    expect(container.textContent).toBe('One Deux ThreeOne Two Three');

    const onRecoverableError = vi.fn();
    const root = await act(async () =>
      hydrateRoot(container, page(GTProvider), { onRecoverableError })
    );
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(container.textContent).toBe('One Deux ThreeOne Two Three');
    expect(
      getReactI18nCache().lookupTranslation('fr', 'Two', { $format: 'ICU' })
    ).toBeUndefined();
    await act(async () => root.unmount());
  });
});
