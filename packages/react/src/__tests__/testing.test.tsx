// @vitest-environment jsdom
import { hashSource } from 'generaltranslation/id';
import { act, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import * as client from '../index.client';
import type * as main from '../index.types';
import * as testing from '../testing';
import { n, part, plural } from '../testing';

const { GTProvider, T, Var, initializeGT, m, msg, t, useGT, useMessages } =
  testing;
const save = msg('Save');

function Probe() {
  const t = useGT();
  const messages = useMessages();
  return (
    <>
      {t`Save`}|{messages(save)}|<T>Save</T>
    </>
  );
}

describe('gt-react/testing', () => {
  it('renders source text with no setup and no provider', () => {
    expect(renderToString(<Probe />).replace(/<!-- -->/g, '')).toBe(
      'Save|Save|Save'
    );
    expect(`${t`Save`}|${m(save)}`).toBe('Save|Save');
    expect(testing.getCurrentMessages()(msg`Hello, ${{ name: 'Ada' }}!`)).toBe(
      'Hello, Ada!'
    );
  });

  it('keeps rendering source text when the app sets GT up and wraps itself in a provider', () => {
    initializeGT({ defaultLocale: 'fr' });

    expect(
      renderToString(
        <GTProvider>
          <Probe />
        </GTProvider>
      ).replace(/<!-- -->/g, '')
    ).toBe('Save|Save|Save');
    expect(
      renderToString(
        <GTProvider>
          <testing.GTSegment
            locale='fr'
            translations={{
              [hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' })]:
                'Enregistrer',
            }}
          >
            <Probe />
          </testing.GTSegment>
        </GTProvider>
      ).replace(/<!-- -->/g, '')
    ).toBe('Save|Save|Save');
    expect(testing.getDefaultLocale()).toBe('fr');
  });

  it.each([
    ['UTC', 'Jan 1, 2026'],
    ['Pacific/Kiritimati', 'Jan 2, 2026'],
  ])('formats source text in the app’s time zone, %s', (timeZone, date) => {
    initializeGT({ defaultLocale: 'en', timeZone });

    expect(
      renderToString(
        <testing.DateTime>{new Date('2026-01-01T12:00:00Z')}</testing.DateTime>
      )
    ).toBe(date);
  });

  it('lets app setup create the browser condition store, and still renders source text', () => {
    expect(() => testing.createOrUpdateBrowserConditionStore({})).not.toThrow();

    expect(renderToString(<Probe />).replace(/<!-- -->/g, '')).toBe(
      'Save|Save|Save'
    );
  });

  describe('with a catalog', () => {
    const name = 'Ada';
    const tabs = (count: number) =>
      msg`${plural({ count }, { one: part`${n} tab`, other: part`${n} tabs` })}` as testing.Msg;
    const close = msg({ context: 'tab' })`Close ${{ name }}` as testing.Msg;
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
      const t = useGT();
      const messages = useMessages();
      return (
        <>
          <T>
            Hello, <Var>{name}</Var>
          </T>
          |
          {[1, 21, 22]
            .map(
              (count) =>
                t`${plural({ count }, { one: part`${n} tab`, other: part`${n} tabs` })}`
            )
            .join(', ')}
          |{messages(close)}
        </>
      );
    }
    const render = () =>
      renderToString(
        <GTProvider>
          <Catalog />
        </GTProvider>
      ).replace(/<!-- -->/g, '');
    const renderOutsideReact = async () => {
      const messages = await testing.getMessages();
      const t = await testing.getGT();
      return `${messages(close)}|${messages(tabs(22))}|${t`${plural({ count: 21 }, { one: part`${n} tab`, other: part`${n} tabs` })}`}|${m(close)}|${testing.getCurrentMessages()(close)}`;
    };

    it('renders the fixture locale from its translations, and loads nothing', async () => {
      initializeGT({
        defaultLocale: 'en',
        locale: 'ru',
        translations: { ru },
        loadTranslations,
      });

      expect(render()).toBe(
        'Привет, Ada|1 вкладка, 21 вкладка, 22 вкладки|Закрыть Ada'
      );
      expect(await renderOutsideReact()).toBe(
        'Закрыть Ada|22 вкладки|21 вкладка|Закрыть Ada|Закрыть Ada'
      );
      expect(testing.getLocales()).toEqual(['en', 'ru']);
      expect(loadTranslations).not.toHaveBeenCalled();
    });

    it('renders the source again when set up without a catalog', async () => {
      initializeGT({ defaultLocale: 'en', locale: 'ru', translations: { ru } });
      initializeGT({ defaultLocale: 'en', loadTranslations });

      expect(render()).toBe('Hello, Ada|1 tab, 21 tabs, 22 tabs|Close Ada');
      expect(await renderOutsideReact()).toBe(
        'Close Ada|22 tabs|21 tabs|Close Ada|Close Ada'
      );
      expect(loadTranslations).not.toHaveBeenCalled();
    });

    it('keeps a renderer from getCurrentMessages() on the setup it was called under', () => {
      initializeGT({ defaultLocale: 'en', locale: 'ru', translations: { ru } });
      const saved = testing.getCurrentMessages();
      initializeGT({ defaultLocale: 'en' });

      expect(saved(close)).toBe('Закрыть Ada');
      expect(testing.getCurrentMessages()(close)).toBe('Close Ada');
    });

    it('returns the same renderer from getCurrentMessages() until the next setup, and tells onCurrentMessagesChange() of that setup, so the two are a store', () => {
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
      initializeGT({ defaultLocale: 'en', locale: 'ru', translations: { ru } });
      function Snapshot() {
        const messages = useSyncExternalStore(
          testing.onCurrentMessagesChange,
          testing.getCurrentMessages
        );
        return <>{messages(close)}</>;
      }
      const element = document.createElement('div');
      const root = createRoot(element);

      act(() => root.render(<Snapshot />));
      const russian = element.textContent;
      expect(testing.getCurrentMessages()).toBe(testing.getCurrentMessages());
      act(() => initializeGT({ defaultLocale: 'en' }));
      const english = element.textContent;
      act(() => root.unmount());
      vi.unstubAllGlobals();

      expect([russian, english]).toEqual(['Закрыть Ada', 'Close Ada']);
    });

    it('reports a function given to onCurrentMessagesChange() that throws, and still sets up and tells the others', () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const failure = new Error('listener failed');
      const heard = vi.fn();
      const stops = [
        testing.onCurrentMessagesChange(() => {
          throw failure;
        }),
        testing.onCurrentMessagesChange(heard),
      ];

      initializeGT({ defaultLocale: 'en', locale: 'ru', translations: { ru } });
      stops.forEach((stop) => stop());

      expect(testing.getCurrentMessages()(close)).toBe('Закрыть Ada');
      expect(heard).toHaveBeenCalledTimes(1);
      expect(error).toHaveBeenCalledWith(failure);
      error.mockRestore();
    });

    it('tells a function given to another copy of the entry, as when a setup file is CommonJS and the test is an ES module', async () => {
      const heard = vi.fn();
      const stop = testing.onCurrentMessagesChange(heard);
      vi.resetModules();
      const copy = await import('../testing');
      heard.mockClear();

      copy.initializeGT({ defaultLocale: 'en' });
      stop();

      expect(copy.initializeGT).not.toBe(initializeGT);
      expect(heard).toHaveBeenCalledTimes(1);
    });

    it('returns a renderer for the new locale from getCurrentMessages() after the condition store changes', async () => {
      initializeGT({ defaultLocale: 'en', locale: 'ru', translations: { ru } });
      const saved = testing.getCurrentMessages();
      testing.createOrUpdateBrowserConditionStore({ locale: 'en' });

      expect(testing.getCurrentMessages()(close)).toBe('Close Ada');
      expect((await testing.getMessages())(close)).toBe('Close Ada');
      expect(saved(close)).toBe('Закрыть Ada');
    });

    it('renders the source for a locale it has no translations for, without warning', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      initializeGT({ defaultLocale: 'en', locale: 'fr' });

      expect((await testing.getMessages())(close)).toBe('Close Ada');
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });
  });

  it('exports every name the client entry exports, each taking what the main entry’s takes', () => {
    // How a test replaces the package with this entry, so every call and its result type-check.
    const mock: typeof main = testing;
    expect(Object.keys(testing).sort()).toEqual(Object.keys(client).sort());
    expect(mock).toBe(testing);
  });
});
