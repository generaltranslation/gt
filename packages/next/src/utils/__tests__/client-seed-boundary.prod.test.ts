// @vitest-environment jsdom
import { afterAll, expect, it, vi } from 'vitest';

const originalNodeEnv = vi.hoisted(() => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  process.env._GENERALTRANSLATION_SPLIT_TRANSLATIONS = 'true';
  return previous;
});

import { createElement, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { hashSource } from 'generaltranslation/id';
import { InternalGTProvider } from '@generaltranslation/react-core/components';
import { useGT } from '@generaltranslation/react-core/hooks';
import { initializeBrowserI18n } from '@generaltranslation/react-core/pure';
// The built module: production React has no development JSX runtime for vitest to compile the source to.
import { Client_TranslationsSeed } from '../../../dist/utils/client-seed-boundary.mjs';

const SAVE = hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' });

afterAll(() => {
  process.env.NODE_ENV = originalNodeEnv;
});

it('in a production browser, gives its translations to an element made inside it that a host above it renders after mount', () => {
  initializeBrowserI18n({
    defaultLocale: 'en',
    locales: ['en', 'fr'],
    cacheUrl: null,
    runtimeUrl: null,
    cacheExpiryTime: null,
  });
  function Save() {
    const t = useGT();
    return createElement('output', null, t`Save`);
  }
  let showInHost!: (element: ReactNode) => void;
  function Host({ children }: { children: ReactNode }) {
    const [shownInHost, setShownInHost] = useState<ReactNode>(null);
    showInHost = setShownInHost;
    return createElement('div', null, children, shownInHost);
  }
  const seed = { locale: 'fr', translations: { [SAVE]: 'Enregistrer' } };
  const container = document.createElement('div');
  const root = createRoot(container);

  flushSync(() =>
    root.render(
      // What gt-react's browser GTProvider renders in production: no store.
      createElement(
        InternalGTProvider,
        { locale: 'fr', translations: { fr: {} }, setLocale: () => {} },
        createElement(
          Host,
          null,
          createElement(Client_TranslationsSeed, {
            seed: Object.assign(Promise.resolve(seed), {
              status: 'fulfilled',
              value: seed,
            }),
          })
        )
      )
    )
  );
  flushSync(() => showInHost(createElement(Save)));

  expect(container.querySelector('output')?.textContent).toBe('Enregistrer');
  root.unmount();
});
