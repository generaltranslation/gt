// @vitest-environment jsdom
import { hashSource } from 'generaltranslation/id';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import * as client from '../index.client';
import type * as main from '../index.types';
import * as spa from '../spa';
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
  it('renders source text with no provider, once a test has named the default locale', async () => {
    expect(() => renderToString(<Probe />)).toThrow(
      /before it has been initialized/
    );

    expect(() => testing.getLiveMessages()).toThrow(
      'Call initializeGT() first'
    );

    // Called as before, with nothing, it says what to pass.
    expect(() => (initializeGT as () => void)()).toThrow(
      'The config has no defaultLocale'
    );
    await expect(
      (testing.initializeGTSPA as () => Promise<void>)()
    ).rejects.toThrow('The config has no defaultLocale');
    initializeGT({ defaultLocale: 'en' });

    expect(renderToString(<Probe />).replace(/<!-- -->/g, '')).toBe(
      'Save|Save|Save'
    );
    expect(`${t`Save`}|${m(save)}`).toBe('Save|Save');
  });

  it('keeps rendering source text when the app sets GT up and wraps itself in a provider and segment', () => {
    initializeGT({ defaultLocale: 'fr' });

    expect(
      renderToString(
        <GTProvider>
          <testing.GTSegment locale='fr' translations={{}}>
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
      return `${messages(close)}|${messages(tabs(22))}|${t`${plural({ count: 21 }, { one: part`${n} tab`, other: part`${n} tabs` })}`}|${m(close)}`;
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
        'Закрыть Ada|22 вкладки|21 вкладка|Закрыть Ada'
      );
      expect(testing.getLocales()).toEqual(['en', 'ru']);
      expect(loadTranslations).not.toHaveBeenCalled();
    });

    it('keeps the fixture locale when setLocale() asks for another, and tells no listener', async () => {
      initializeGT({ defaultLocale: 'en', locale: 'ru', translations: { ru } });
      const listener = vi.fn();
      const stop = testing.onLocaleChange(listener);

      await testing.setLocale('en');
      stop();

      expect(testing.getLocale()).toBe('ru');
      expect(listener).not.toHaveBeenCalled();
    });

    it('renders the source again when set up without a catalog', async () => {
      initializeGT({ defaultLocale: 'en', locale: 'ru', translations: { ru } });
      const live = testing.getLiveMessages();
      expect(live(close)).toBe('Закрыть Ada');
      initializeGT({ defaultLocale: 'en', loadTranslations });
      expect(live(close)).toBe('Close Ada');

      expect(render()).toBe('Hello, Ada|1 tab, 21 tabs, 22 tabs|Close Ada');
      expect(await renderOutsideReact()).toBe(
        'Close Ada|22 tabs|21 tabs|Close Ada'
      );
      expect(loadTranslations).not.toHaveBeenCalled();
    });

    it('renders the source for a locale it has no translations for, without warning', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      initializeGT({ defaultLocale: 'en', locale: 'fr' });

      expect((await testing.getMessages())(close)).toBe('Close Ada');
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });
  });

  it('exports every name the client entry and gt-react/spa export, each taking what the real one takes', () => {
    // How a test replaces both entries with this one, so every call and its result type-check.
    const mock: typeof main & typeof spa = testing;
    expect(Object.keys(testing).sort()).toEqual(
      [...Object.keys(client), ...Object.keys(spa)].sort()
    );
    expect(mock).toBe(testing);
  });

  it('starts an app that calls initializeGTSPA() without its loader', async () => {
    const loadTranslations = vi.fn(async () => ({}));

    await testing.initializeGTSPA({
      defaultLocale: 'en',
      locales: ['en', 'de'],
      loadTranslations,
    });

    expect(loadTranslations).not.toHaveBeenCalled();
    expect(t`Save`).toBe('Save');
  });
});
