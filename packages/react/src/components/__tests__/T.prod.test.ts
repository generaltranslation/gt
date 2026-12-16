// @vitest-environment jsdom
import { afterAll, describe, expect, it, vi } from 'vitest';

const originalNodeEnv = vi.hoisted(() => {
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  return prev;
});

import { createElement, memo, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { hashSource } from 'generaltranslation/id';
import {
  GTSegment,
  InternalGTProvider,
  T,
} from '@generaltranslation/react-core/components';
import {
  I18nStore,
  updateGlobalTranslationsSnapshot,
} from '@generaltranslation/react-core/pure';
import { useGT } from '@generaltranslation/react-core/hooks';
import {
  DictionaryProvider,
  useTranslations,
} from '@generaltranslation/react-core/compat';
import { renderToStaticMarkup } from 'react-dom/server';
import { initializeGTSRAClient } from '../../setup/initializeGTSRAClient';
import { GTProvider as ServerProvider } from '../../../dist/index.server.mjs';
import { GTProvider as BrowserProvider } from '../../../dist/index.client.mjs';

function resetI18nGlobals() {
  const gt = Reflect.get(globalThis, '__generaltranslation');
  if (gt && typeof gt === 'object') {
    Reflect.deleteProperty(gt, 'i18n');
  }
}

describe('production translations under a controlled provider', () => {
  afterAll(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  it('renders the same source-only segmented fallback on the server and browser', () => {
    initializeGTSRAClient({ defaultLocale: 'en', locales: ['en', 'fr'] });
    const hash = hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' });
    function Save() {
      const t = useGT();
      return t`Save`;
    }
    updateGlobalTranslationsSnapshot({ fr: { [hash]: 'Enregistrer' } });
    const fallback = createElement(
      GTSegment,
      {
        locale: 'fr',
        translations: { [hash]: 'Sauver' },
      },
      createElement(Save),
      createElement(
        InternalGTProvider,
        {
          locale: 'fr',
          translations: { fr: { [hash]: 'Nested' } },
          setLocale: vi.fn(),
        },
        createElement(Save)
      )
    );
    for (const Provider of [ServerProvider, BrowserProvider]) {
      expect(
        renderToStaticMarkup(
          createElement(Provider, { locale: 'fr', fallback })
        )
      ).toBe('SaveNested');
    }
  });

  it('uses the provider first and the global snapshot for missing translations', () => {
    initializeGTSRAClient({ defaultLocale: 'en', locales: ['en', 'fr'] });
    const hash = (source: string) =>
      hashSource({ source, dataFormat: 'MESSAGE_TREE' });
    updateGlobalTranslationsSnapshot({
      fr: { [hash('Save')]: 'Enregistrer', [hash('Open')]: 'Ouvrir' },
    });

    function Buttons() {
      const t = useGT();
      return [t`Save`, t`Open`].join(' ');
    }
    const html = renderToStaticMarkup(
      createElement(
        InternalGTProvider,
        {
          locale: 'fr',
          translations: { fr: { [hash('Save')]: 'Sauver' } },
          setLocale: vi.fn(),
        },
        createElement(Buttons)
      )
    );
    expect(html).toBe('Sauver Ouvrir');
  });

  it('renders a missing dictionary entry from the translation snapshot without a store', () => {
    initializeGTSRAClient({ defaultLocale: 'en', locales: ['en', 'fr'] });
    function Greeting() {
      const t = useTranslations();
      return t('greeting');
    }
    const hash = hashSource({ source: 'Hello', dataFormat: 'ICU' });
    const html = renderToStaticMarkup(
      createElement(
        InternalGTProvider,
        {
          locale: 'fr',
          translations: { fr: { [hash]: 'Bonjour' } },
          setLocale: vi.fn(),
        },
        createElement(
          DictionaryProvider,
          { dictionaries: { en: { greeting: 'Hello' } } },
          createElement(Greeting)
        )
      )
    );
    expect(html).toBe('Bonjour');
  });

  it('follows in-place locale switches (de -> fr -> de) through a memoized <T> without subscribing', () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    const saveHash = hashSource({ source: 'Save', dataFormat: 'JSX' });
    const translations = {
      de: { [saveHash]: 'Speichern' },
      fr: { [saveHash]: 'Enregistrer' },
    };

    resetI18nGlobals();
    initializeGTSRAClient({
      defaultLocale: 'en',
      locales: ['en', 'de', 'fr'],
      loadTranslations: async (locale) =>
        translations[locale as keyof typeof translations] ?? {},
    });
    const i18nStore = new I18nStore();
    const subscribeSpy = vi.spyOn(i18nStore, 'subscribeToTranslate');

    const MemoLabel = memo(function MemoLabel() {
      return createElement(T, null, 'Save');
    });

    let setLocale!: (next: string) => void;
    function App() {
      const [locale, updateLocale] = useState('de');
      setLocale = updateLocale;
      return createElement(
        InternalGTProvider,
        {
          locale,
          translations,
          i18nStore,
          setLocale: updateLocale,
        },
        createElement(MemoLabel)
      );
    }

    try {
      flushSync(() => root.render(createElement(App)));
      expect(container.textContent).toBe('Speichern');

      flushSync(() => setLocale('fr'));
      expect(container.textContent).toBe('Enregistrer');

      flushSync(() => setLocale('de'));
      expect(container.textContent).toBe('Speichern');
      expect(subscribeSpy).not.toHaveBeenCalled();
    } finally {
      flushSync(() => root.unmount());
      resetI18nGlobals();
      vi.restoreAllMocks();
    }
  });
});
