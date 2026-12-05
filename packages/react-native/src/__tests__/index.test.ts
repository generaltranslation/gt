import { hashSource } from 'generaltranslation/id';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { initializeI18nConfig } from '@generaltranslation/react-core/pure';
import { msg, n, part, plural } from 'gt-i18n';
import type { Msg } from '../testing';

// The barrel file re-exports GTProvider, which imports real react-native
// components. react-native's own entrypoint uses Flow syntax vitest/Vite
// can't parse, so it must be mocked before importing '../index' at all —
// same approach as NativeGtReactNative.test.ts.
const reactNative = vi.hoisted(() => ({ loaded: false }));
vi.mock('react-native', () => {
  reactNative.loaded = true;
  return {
    Platform: { OS: 'ios' },
    TurboModuleRegistry: { getEnforcing: vi.fn(), get: vi.fn() },
    ActivityIndicator: 'ActivityIndicator',
    StyleSheet: { create: (styles: unknown) => styles },
    View: 'View',
  };
});

// First, while react-native has not been loaded by another test.
describe('gt-react-native/testing', () => {
  it('renders source text without loading react-native or any setup', async () => {
    const testing = await import('../testing');
    const t = await testing.getGT();

    expect(t`Hello, ${{ name: 'Ada' }}!`).toBe('Hello, Ada!');
    expect(
      testing.getCurrentMessages()(testing.msg`Hello, ${{ name: 'Ada' }}!`)
    ).toBe('Hello, Ada!');
    expect(testing.getLocale()).toBe('en');
    expect(reactNative.loaded).toBe(false);
  });

  it('renders a catalog without loading react-native or the app’s loader, until set up without one', async () => {
    const testing = await import('../testing');
    const name = 'Ada';
    const tabs = (count: number) =>
      msg`${plural({ count }, { one: part`${n} tab`, other: part`${n} tabs` })}` as Msg;
    const close = msg({ context: 'tab' })`Close ${{ name }}` as Msg;
    const ru = {
      [hashSource({
        dataFormat: 'JSX',
        source: ['Hello, ', { i: 1, v: 'v' }],
      })]: ['Привет, ', { i: 1, v: 'v' }],
      [tabs(1).$_hash]: [
        [
          'count',
          'plural',
          {
            one: [0, ' вкладка'],
            few: [0, ' вкладки'],
            many: [0, ' вкладок'],
            other: [0, ' вкладки'],
          },
        ],
      ],
      [close.$_hash]: ['Закрыть ', ['name']],
    };
    const loadTranslations = vi.fn(async () => ru);
    function Catalog() {
      const t = testing.useGT();
      const messages = testing.useMessages();
      return [
        createElement(
          testing.T,
          null,
          'Hello, ',
          createElement(testing.Var, null, name)
        ),
        [1, 21, 22]
          .map(
            (count) =>
              t`${plural({ count }, { one: part`${n} tab`, other: part`${n} tabs` })}`
          )
          .join(', '),
        messages(close),
      ].map((child, index) => createElement('p', { key: index }, child));
    }
    const render = async () => {
      const messages = await testing.getMessages();
      return [
        renderToString(
          createElement(testing.GTProvider, null, createElement(Catalog))
        ).replace(/<!-- -->/g, ''),
        messages(tabs(22)),
        testing.getCurrentMessages()(tabs(22)),
        testing.getLocale(),
      ];
    };

    testing.initializeGT({
      defaultLocale: 'en',
      locale: 'ru',
      translations: { ru },
      loadTranslations,
    });
    expect(await render()).toEqual([
      '<p>Привет, Ada</p><p>1 вкладка, 21 вкладка, 22 вкладки</p><p>Закрыть Ada</p>',
      '22 вкладки',
      '22 вкладки',
      'ru',
    ]);

    testing.initializeGT({ defaultLocale: 'en', loadTranslations });
    expect(await render()).toEqual([
      '<p>Hello, Ada</p><p>1 tab, 21 tabs, 22 tabs</p><p>Close Ada</p>',
      '22 tabs',
      '22 tabs',
      'en',
    ]);
    expect(loadTranslations).not.toHaveBeenCalled();
    expect(reactNative.loaded).toBe(false);

    testing.initializeGT({
      defaultLocale: 'en',
      locale: 'ru',
      translations: { ru },
    });
    const saved = testing.getCurrentMessages();
    expect(testing.getCurrentMessages()).toBe(saved);
    const heard = vi.fn();
    const stop = testing.onCurrentMessagesChange(heard);
    testing.initializeGT({ defaultLocale: 'en' });
    stop();
    expect(heard).toHaveBeenCalledTimes(1);
    expect([saved(close), testing.getCurrentMessages()(close)]).toEqual([
      'Закрыть Ada',
      'Close Ada',
    ]);
  });

  it('exports every name the main entry exports', async () => {
    const testing = await import('../testing');
    const main = await import('../index');

    expect(Object.keys(testing).sort()).toEqual(Object.keys(main).sort());
  });
});

describe('gt-react-native package exports', () => {
  it('exports getLocaleProperties, matching the gt-react entrypoint', async () => {
    initializeI18nConfig(
      {
        defaultLocale: 'en-US',
        locales: ['en-US', 'de-AT'],
      },
      'server-render'
    );

    const { getLocaleProperties } = await import('../index');
    const properties = getLocaleProperties('de-AT');

    expect(properties.code).toBe('de-AT');
    expect(properties.languageCode).toBe('de');
    expect(properties.regionCode).toBe('AT');
  });

  it('matches the gt-react client entry apart from platform-specific exports', async () => {
    const reactOnly = [
      // Client-rendered (SPA) only: they read a global locale store, which
      // React Native does not register.
      't',
      'm',
      'initializeGTSPA',
      'createOrUpdateBrowserConditionStore',
      // DOM UI and browser request parsing.
      'LocaleSelector',
      'RegionSelector',
      'parseLocale',
      // Server-rendered and compiler-injected.
      'Tx',
      'GtInternalTranslateJsx',
      'GtInternalVar',
      'GtInternalRuntimeTranslateJsx',
    ];
    const reactNativeOnly = [
      'getLocale',
      'getLocaleFromNativeStore',
      'getNativeLocales',
    ];

    const reactNative = await import('../index');
    const react = await import('../../../react/src/index.client');

    expect(
      Object.keys(reactNative)
        .filter((name) => !reactNativeOnly.includes(name))
        .sort()
    ).toEqual(
      Object.keys(react)
        .filter((name) => !reactOnly.includes(name))
        .sort()
    );
    for (const name of [
      'useGT',
      'useMessages',
      'msg',
      'isMsg',
      'derive',
    ] as const) {
      expect(reactNative[name]).toBe(react[name]);
    }
  });
});
