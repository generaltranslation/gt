// @vitest-environment jsdom
import React, { act, Suspense, type ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashMessage } from 'gt-i18n/internal';
import {
  getReactI18nCache,
  internalInitializeGTSRA,
} from '@generaltranslation/react-core/pure';
import { GTSegment } from '@generaltranslation/react-core/components';
import { useGT } from '@generaltranslation/react-core/hooks';
import { BrowserGTProvider } from '../BrowserGTProvider';
import { ServerGTProvider } from '../ServerGTProvider';
import type { SharedGTProviderProps } from '../GTProviderProps';

function Message({ source }: { source: string }) {
  const t = useGT();
  return <span>{t(source)}</span>;
}

const hash = (source: string) => hashMessage(source, { $format: 'ICU' });

beforeEach(() => {
  const registry = Reflect.get(globalThis, '__generaltranslation');
  // Preserve the React context captured when InternalGTProvider was imported.
  if (registry) Reflect.deleteProperty(registry, 'i18n');
  internalInitializeGTSRA({ defaultLocale: 'en', locales: ['en', 'fr'] });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});

describe('GTSegment under ServerGTProvider', () => {
  it('layers its translations over the provider and an outer segment', () => {
    expect(
      renderToStaticMarkup(
        <ServerGTProvider
          locale='fr'
          translations={{ fr: { [hash('One')]: 'Un', [hash('Two')]: 'Deux' } }}
        >
          <GTSegment locale='fr' translations={{ [hash('Two')]: 'Deux!' }}>
            <GTSegment locale='fr' translations={{ [hash('Three')]: 'Trois' }}>
              <Message source='One' />
              <Message source='Two' />
              <Message source='Three' />
            </GTSegment>
          </GTSegment>
          <Message source='Three' />
        </ServerGTProvider>
      )
    ).toBe(
      '<span>Un</span><span>Deux!</span><span>Trois</span><span>Three</span>'
    );
  });

  it('ignores a segment for another locale', () => {
    expect(
      renderToStaticMarkup(
        <ServerGTProvider locale='fr' translations={{ fr: {} }}>
          <GTSegment locale='de' translations={{ [hash('One')]: 'Eins' }}>
            <Message source='One' />
          </GTSegment>
        </ServerGTProvider>
      )
    ).toBe('<span>One</span>');
  });

  it('renders source outside every segment even when the server cache holds the translation', () => {
    getReactI18nCache().updateTranslations({ fr: { [hash('One')]: 'Un' } });
    expect(
      renderToStaticMarkup(
        <ServerGTProvider locale='fr' translations={{ fr: {} }}>
          <Message source='One' />
        </ServerGTProvider>
      )
    ).toBe('<span>One</span>');
  });
});

describe('nested providers holding different translations', () => {
  type Provider = (props: SharedGTProviderProps) => ReactNode;
  const full = { fr: { [hash('One')]: 'Un' } };
  const empty = { fr: {} };
  const message = (
    <Suspense fallback={null}>
      <Message source='One' />
    </Suspense>
  );

  it.each([
    [
      'inside the inner provider',
      (P: Provider) => (
        <P locale='fr' translations={full}>
          <P locale='fr' translations={empty}>
            {message}
          </P>
        </P>
      ),
    ],
    [
      'beside the inner provider',
      (P: Provider) => (
        <P locale='fr' translations={empty}>
          <P locale='fr' translations={full} />
          {message}
        </P>
      ),
    ],
  ])('hydrates a message %s as the server rendered it', async (_, page) => {
    const container = document.createElement('div');
    container.innerHTML = renderToString(page(ServerGTProvider));
    expect(container.textContent).toBe('One');

    const onRecoverableError = vi.fn();
    const root = await act(async () =>
      hydrateRoot(container, page(BrowserGTProvider), { onRecoverableError })
    );
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(container.textContent).toBe('One');
    await act(async () => root.unmount());
  });
});
