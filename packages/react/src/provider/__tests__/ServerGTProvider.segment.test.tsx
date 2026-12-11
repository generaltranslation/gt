import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { hashMessage } from 'gt-i18n/internal';
import {
  getReactI18nCache,
  internalInitializeGTSRA,
} from '@generaltranslation/react-core/pure';
import { GTSegment } from '@generaltranslation/react-core/components';
import { useGT } from '@generaltranslation/react-core/hooks';
import { ServerGTProvider } from '../ServerGTProvider';

function Message({ source }: { source: string }) {
  const t = useGT();
  return <span>{t(source)}</span>;
}

const hash = (source: string) => hashMessage(source, { $format: 'ICU' });

describe('GTSegment under ServerGTProvider', () => {
  beforeEach(() => {
    const registry = Reflect.get(globalThis, '__generaltranslation');
    // Preserve the React context captured when InternalGTProvider was imported.
    if (registry) Reflect.deleteProperty(registry, 'i18n');
    internalInitializeGTSRA({ defaultLocale: 'en', locales: ['en', 'fr'] });
  });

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
