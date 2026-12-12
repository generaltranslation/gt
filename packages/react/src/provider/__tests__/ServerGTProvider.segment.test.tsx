// @vitest-environment jsdom
import React, { act, Suspense, use, type ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getGTInternal, hashMessage } from 'gt-i18n/internal';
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

function initialize(credentials?: { projectId: string; devApiKey: string }) {
  const registry = Reflect.get(globalThis, '__generaltranslation');
  // Preserve the React context captured when InternalGTProvider was imported.
  if (registry) Reflect.deleteProperty(registry, 'i18n');
  internalInitializeGTSRA({
    defaultLocale: 'en',
    locales: ['en', 'fr'],
    cacheUrl: null,
    ...credentials,
  });
}

beforeEach(() => {
  initialize();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});

afterEach(() => {
  vi.unstubAllEnvs();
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

describe('a hydrated provider', () => {
  it('gives code outside React its translations', async () => {
    const translations = { fr: { [hash('One')]: 'Un' } };
    const container = document.createElement('div');
    container.innerHTML = renderToString(
      <ServerGTProvider locale='fr' translations={translations} />
    );

    const root = await act(async () =>
      hydrateRoot(
        container,
        <BrowserGTProvider locale='fr' translations={translations} />
      )
    );
    const t = await getGTInternal({ locale: 'fr', enableI18n: true });
    expect(t('One')).toBe('Un');
    await act(async () => root.unmount());
  });

  it('renders a translation it requests at runtime from the shared cache once each copy hydrates', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    initialize({ projectId: 'project', devApiKey: 'dev-key' });
    const page = (P: typeof BrowserGTProvider) => (
      <P locale='fr' translations={{ fr: {} }}>
        <P locale='fr' translations={{ fr: { [hash('One')]: 'Un' } }} />
        <Message source='One' />
        <Suspense fallback={null}>
          <Message source='One' />
        </Suspense>
      </P>
    );
    const container = document.createElement('div');
    container.innerHTML = renderToString(page(ServerGTProvider));

    const onRecoverableError = vi.fn();
    const root = await act(async () =>
      hydrateRoot(container, page(BrowserGTProvider), { onRecoverableError })
    );
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(container.textContent).toBe('UnUn');
    await act(async () => root.unmount());
  });

  it('gives a click handler a translation it requests at runtime from the shared cache', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    initialize({ projectId: 'project', devApiKey: 'dev-key' });
    const onClick = vi.fn();
    const Button = ({ message }: { message: string }) => {
      const t = useGT();
      return <button onClick={() => onClick(t(message))} />;
    };
    const page = (P: typeof BrowserGTProvider) => (
      <P locale='fr' translations={{ fr: {} }}>
        <P locale='fr' translations={{ fr: { [hash('One')]: 'Un' } }} />
        <Message source='One' />
        <Button message='One' />
      </P>
    );
    const container = document.createElement('div');
    document.body.appendChild(container);
    container.innerHTML = renderToString(page(ServerGTProvider));

    const root = await act(async () =>
      hydrateRoot(container, page(BrowserGTProvider))
    );
    expect(container.textContent).toBe('Un');
    await act(async () => container.querySelector('button')!.click());
    expect(onClick).toHaveBeenCalledWith('Un');
    await act(async () => root.unmount());
    container.remove();
  });

  it('keeps the server HTML of a suspended child when its parent already has the translation', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    initialize({ projectId: 'project', devApiKey: 'dev-key' });
    const Child = (props: { text: string; pending?: Promise<void> }) => {
      if (props.pending) use(props.pending);
      return <i>{props.text}</i>;
    };
    const Parent = ({ pending }: { pending?: Promise<void> }) => {
      const t = useGT();
      return (
        <Suspense fallback={<b>Loading</b>}>
          <Child text={t('One')} pending={pending} />
        </Suspense>
      );
    };
    const page = (P: typeof BrowserGTProvider, pending?: Promise<void>) => (
      <P locale='fr' translations={{ fr: { [hash('One')]: 'Un' } }}>
        <Parent pending={pending} />
      </P>
    );
    const container = document.createElement('div');
    container.innerHTML = renderToString(page(ServerGTProvider));
    const serverNode = container.querySelector('i');

    let release!: () => void;
    const pending = new Promise<void>((resolve) => (release = resolve));
    const root = await act(async () =>
      hydrateRoot(container, page(BrowserGTProvider, pending))
    );
    expect(container.querySelector('i')).toBe(serverNode);
    await act(async () => release());
    expect(container.querySelector('i')).toBe(serverNode);
    expect(container.textContent).toBe('Un');
    await act(async () => root.unmount());
  });
});
