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
  InternalGTProvider,
  T,
} from '@generaltranslation/react-core/components';
import { I18nStore } from '@generaltranslation/react-core/pure';
import { initializeGTSRAClient } from '../../setup/initializeGTSRAClient';

function resetI18nGlobals() {
  const gt = Reflect.get(globalThis, '__generaltranslation');
  if (gt && typeof gt === 'object') {
    Reflect.deleteProperty(gt, 'i18n');
  }
}

describe('production <T> under a controlled provider', () => {
  afterAll(() => {
    process.env.NODE_ENV = originalNodeEnv;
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
          region: undefined,
          enableI18n: true,
          translations,
          i18nStore,
          setLocale: updateLocale,
          setRegion: () => {},
          setEnableI18n: () => {},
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
