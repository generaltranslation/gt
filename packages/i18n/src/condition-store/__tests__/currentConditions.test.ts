import { hashSource } from 'generaltranslation/id';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setWritableConditionStore } from '../singleton-operations';
import { I18nCache } from '../../i18n-cache/I18nCache';
import { setI18nCache } from '../../i18n-cache/singleton-operations';
import { initializeI18nConfig } from '../../i18n-config/singleton-operations';
import { m, msg, onLocaleChange, part, plural, n, t } from '../../index';
import {
  expectPublisher,
  followConditionStore,
  publishConditions,
  readPublishedConditions,
  tellListeners,
  type Published,
} from '../currentConditions';

const saveHash = hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' });
const cutSaveHash = hashSource({
  source: 'Save',
  dataFormat: 'MESSAGE_TREE',
  maxChars: 20,
});
const catalog = (save: string) => ({ [saveHash]: save, [cutSaveHash]: save });
// The call a compiler emits for the template, which GT's type leaves out.
const precomputed = {
  $_hash: saveHash,
  $_tree: 'Save',
} as unknown as TemplateStringsArray;

const renders: [string, () => string][] = [
  ['t', () => t`Save`],
  ['t with options', () => t({ maxChars: 20 })`Save`],
  ['t given a precomputed message', () => t(precomputed)],
  ['m', () => m(msg('Save'))],
];
const files = (count: number) =>
  t`${plural({ count }, { one: part`${n} file`, other: part`${n} files` })}`;

/** What a provider that holds German translations publishes. */
function conditions(overrides: Partial<Published> = {}): Published {
  const translations = { de: catalog('Speichern') };
  return {
    locale: 'de',
    enableI18n: true,
    translations,
    lookupTranslation: (_tree, options) =>
      translations[options.$locale as 'de']?.[options.$_hash],
    translate: async () => undefined,
    ...overrides,
  };
}

/**
 * GT set up as gt-react's `initializeGT()` leaves it: a config and a cache,
 * and no condition store. In a browser or an app it also says that a provider
 * will publish; on a server it does not.
 */
function setUpWithoutLocale({
  server = false,
  ...config
}: {
  server?: boolean;
  apiKey?: string;
  projectId?: string;
}) {
  initializeI18nConfig({
    defaultLocale: 'en',
    locales: ['en', 'de', 'fr'],
    ...config,
  });
  const cache = new I18nCache({ loadTranslations: async () => ({}) });
  cache.updateTranslations({ fr: catalog('Enregistrer') });
  setI18nCache(cache);
  if (!server) expectPublisher();
}

/** The condition store of a program that serves one user at a time, in French. */
function followFrench() {
  setWritableConditionStore({
    getLocale: () => 'fr',
    getEnableI18n: () => true,
  });
  followConditionStore();
}

describe('the current conditions', () => {
  let error: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    Reflect.deleteProperty(globalThis, '__generaltranslation');
    error = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    error.mockRestore();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  describe.each(renders)('%s', (_name, render) => {
    it('renders in the locale of a mounted provider, from the translations it holds, before the condition store', () => {
      setUpWithoutLocale({});
      followFrench();
      expect(render()).toBe('Enregistrer');

      const release = publishConditions(conditions());
      expect(render()).toBe('Speichern');

      release();
      expect(render()).toBe('Enregistrer');
    });

    it('renders the source under a provider with translation off', () => {
      setUpWithoutLocale({});
      const lookupTranslation = vi.fn(() => 'Speichern');
      publishConditions(conditions({ enableI18n: false, lookupTranslation }));

      expect(render()).toBe('Save');
      expect(lookupTranslation).not.toHaveBeenCalled();
    });

    it('renders the source, with no error, while GT is set up and no locale is known yet', () => {
      setUpWithoutLocale({});

      expect(render()).toBe('Save');
      expect(error).not.toHaveBeenCalled();
    });

    it.each([
      [
        'GT was never set up',
        () => {},
        /was called before GT was set up[^]*Message: "Save"/,
      ],
      [
        'a server holds the locale of each request',
        () => {
          setUpWithoutLocale({ server: true });
          setWritableConditionStore({
            getLocale: () => 'fr',
            getEnableI18n: () => true,
          });
        },
        /cannot follow the locale of a request[^]*Message: "Save"/,
      ],
      [
        'a server renders a provider',
        () => {
          setUpWithoutLocale({ server: true });
        },
        /cannot follow the locale of a request[^]*Message: "Save"/,
      ],
    ])(
      'throws in development, and reports and renders the source in production, when %s',
      (_case, setUp, message) => {
        setUp();
        vi.stubEnv('NODE_ENV', 'development');
        expect(render).toThrow(message);

        vi.stubEnv('NODE_ENV', 'production');
        expect(render()).toBe('Save');
        expect(error).toHaveBeenCalledExactlyOnceWith(
          expect.stringMatching(message)
        );
        expect(error).toHaveBeenCalledWith(
          expect.stringContaining('The source message was rendered')
        );
      }
    );
  });

  it.each([
    ['on', true, 1],
    ['off', false, 0],
  ])(
    'reads the condition store once for a precomputed message with translation %s',
    (_name, enableI18n, localeReads) => {
      setUpWithoutLocale({});
      const getLocale = vi.fn(() => 'fr');
      const getEnableI18n = vi.fn(() => enableI18n);
      setWritableConditionStore({ getLocale, getEnableI18n });
      followConditionStore();

      expect(t(precomputed)).toBe(enableI18n ? 'Enregistrer' : 'Save');
      expect(getEnableI18n).toHaveBeenCalledTimes(1);
      expect(getLocale).toHaveBeenCalledTimes(localeReads);
    }
  );

  it('stops following a condition store once another store takes its place', () => {
    setUpWithoutLocale({ server: true });
    followFrench();
    expect(t`Save`).toBe('Enregistrer');

    // As a server's setup does in the same process: its store holds the locale of each request.
    setWritableConditionStore({
      getLocale: () => 'fr',
      getEnableI18n: () => true,
    });
    expect(t`Save`).toBe('Save');
    expect(error).toHaveBeenCalledOnce();
  });

  it('stops expecting a provider once GT is set up again by something that expects none', () => {
    setUpWithoutLocale({});
    expect(t`Save`).toBe('Save');
    expect(error).not.toHaveBeenCalled();

    // As a server's setup does in the same process.
    setUpWithoutLocale({ server: true });
    expect(t`Save`).toBe('Save');
    expect(error).toHaveBeenCalledOnce();
  });

  it('formats a plural in the library locale when GT was never set up', () => {
    expect(`${files(1)}, ${files(2)}`).toBe('1 file, 2 files');
    expect(error).toHaveBeenCalledTimes(2);
  });

  it('asks nothing of a provider that publishes the source lookup', async () => {
    const { lookupSource } = await import('../../internal');
    setUpWithoutLocale({ apiKey: 'dev-key', projectId: 'project-id' });
    vi.stubEnv('NODE_ENV', 'development');
    const translate = vi.fn(async () => undefined);
    publishConditions(
      conditions({ locale: 'en', lookupTranslation: lookupSource, translate })
    );

    expect(`${t`Save`} ${m('Close')}`).toBe('Save Close');
    expect(translate).not.toHaveBeenCalled();
  });

  describe('in dev hot reload', () => {
    const closeHash = hashSource({
      source: 'Close',
      dataFormat: 'MESSAGE_TREE',
    });

    it.each([
      ['t', () => t`Close`],
      ['m', () => m('Close')],
    ])(
      'sends a translation that %s misses under a provider through that provider, and tells listeners once it arrives',
      async (_name, render) => {
        setUpWithoutLocale({ apiKey: 'dev-key', projectId: 'project-id' });
        vi.stubEnv('NODE_ENV', 'development');
        const arrived: Record<string, string> = {};
        let arrive!: () => void;
        const translate = vi.fn(
          () => new Promise<void>((resolve) => (arrive = resolve))
        );
        publishConditions(
          conditions({
            lookupTranslation: (_tree, options) => arrived[options.$_hash],
            translate,
          })
        );
        await Promise.resolve();
        const heard = vi.fn(() => render());
        onLocaleChange(heard);

        expect(render()).toBe('Close');
        expect(translate).toHaveBeenCalledExactlyOnceWith(
          'Close',
          expect.objectContaining({ $locale: 'de', $_hash: closeHash })
        );
        expect(heard).not.toHaveBeenCalled();

        arrived[closeHash] = 'Schließen';
        arrive();
        await vi.waitFor(() => expect(heard).toHaveBeenCalledOnce());
        expect(heard).toHaveReturnedWith('Schließen');
        expect(translate).toHaveBeenCalledOnce();
      }
    );

    it('tells listeners once of translations that arrive together, however often each was read', async () => {
      setUpWithoutLocale({ apiKey: 'dev-key', projectId: 'project-id' });
      vi.stubEnv('NODE_ENV', 'development');
      const arrived: Record<string, string> = {};
      const waiting: (() => void)[] = [];
      publishConditions(
        conditions({
          lookupTranslation: (_tree, options) => arrived[options.$_hash],
          translate: () =>
            new Promise<void>((resolve) => waiting.push(resolve)),
        })
      );
      await Promise.resolve();
      const heard = vi.fn();
      onLocaleChange(heard);

      expect([t`Close`, t`Close`, m('Close'), m('Open')]).toEqual([
        'Close',
        'Close',
        'Close',
        'Open',
      ]);
      arrived[closeHash] = 'Schließen';
      arrived[hashSource({ source: 'Open', dataFormat: 'MESSAGE_TREE' })] =
        'Öffnen';
      waiting.forEach((arrive) => arrive());
      await new Promise((resolve) => setTimeout(resolve));

      expect(heard).toHaveBeenCalledOnce();
    });

    it('does not tell listeners of a translation that never arrives, which they would ask for again', async () => {
      setUpWithoutLocale({ apiKey: 'dev-key', projectId: 'project-id' });
      vi.stubEnv('NODE_ENV', 'development');
      const translate = vi.fn(async () => undefined);
      publishConditions(
        conditions({ lookupTranslation: () => undefined, translate })
      );
      await Promise.resolve();
      const heard = vi.fn(() => t`Close`);
      onLocaleChange(heard);

      expect(t`Close`).toBe('Close');
      // Past every microtask the request settles in.
      await new Promise((resolve) => setTimeout(resolve));

      expect(translate).toHaveBeenCalledOnce();
      expect(heard).not.toHaveBeenCalled();
    });
  });

  describe('onLocaleChange()', () => {
    it('tells listeners of the current locale once a provider publishes, and of the source locale once it unmounts', async () => {
      setUpWithoutLocale({});
      const rendered: string[] = [];
      const stop = onLocaleChange((locale) =>
        rendered.push(`${locale}: ${t`Save`}`)
      );
      expect(t`Save`).toBe('Save');

      const release = publishConditions(conditions());
      await Promise.resolve();
      release();
      await Promise.resolve();
      stop();

      expect(rendered).toEqual(['de: Speichern', 'en: Save']);
    });

    it.each([
      [
        'a provider with translation off',
        () => publishConditions(conditions({ enableI18n: false })),
      ],
      [
        'a condition store with translation off',
        () => {
          setWritableConditionStore({
            getLocale: () => 'fr',
            getEnableI18n: () => false,
          });
          followConditionStore();
          tellListeners();
        },
      ],
    ])(
      'gives listeners the default locale, which t and m render in, under %s',
      async (_case, change) => {
        setUpWithoutLocale({});
        const heard = vi.fn();
        onLocaleChange(heard);

        change();
        await Promise.resolve();

        expect(heard).toHaveBeenCalledExactlyOnceWith('en');
        expect(t`Save`).toBe('Save');
      }
    );

    it('tells no listener on a server, where a request that fills a translation would wake the listeners of every other', async () => {
      setUpWithoutLocale({ server: true });
      setWritableConditionStore({
        getLocale: () => 'fr',
        getEnableI18n: () => true,
      });
      const heard = vi.fn();
      const stop = onLocaleChange(heard);

      tellListeners();
      stop();

      expect(heard).not.toHaveBeenCalled();
    });

    it('keeps no listener on a server that is set up, where each request would add one', () => {
      setUpWithoutLocale({ server: true });
      const heard = vi.fn();
      onLocaleChange(heard);

      // What was a server turns out to serve one user: only a listener that was kept would hear of it.
      followFrench();
      tellListeners();

      expect(heard).not.toHaveBeenCalled();
    });

    it('keeps a listener added before GT is set up, as a script adds one before initializeGT()', () => {
      const heard = vi.fn();
      onLocaleChange(heard);

      setUpWithoutLocale({ server: true });
      followFrench();
      tellListeners();

      expect(heard).toHaveBeenCalledExactlyOnceWith('fr');
    });

    it('publishes and tells its listeners where there is no queueMicrotask', async () => {
      setUpWithoutLocale({});
      // An older browser. React's own test queue needs it, so this cannot go through a provider.
      vi.stubGlobal('queueMicrotask', undefined);
      const heard = vi.fn();
      const stop = onLocaleChange(heard);
      const published = conditions();

      const release = publishConditions(published);
      await Promise.resolve();

      expect(readPublishedConditions()).toBe(published);
      expect(heard).toHaveBeenCalledExactlyOnceWith('de');
      release();
      stop();
    });

    it('tells each listener once of a change of locale during which one starts listening again', async () => {
      setUpWithoutLocale({});
      const releaseGerman = publishConditions(conditions());
      await Promise.resolve();
      const heard: string[] = [];
      const heardByOther: string[] = [];
      let stop = () => {};
      const listen = () => {
        stop = onLocaleChange((locale) => {
          heard.push(locale);
          // As a widget does that listens again each time it is rebuilt.
          stop();
          if (heard.length < 5) listen();
        });
      };
      listen();
      const stopOther = onLocaleChange((locale) => heardByOther.push(locale));

      // A change of locale releases one set of conditions and publishes the next in the same commit.
      releaseGerman();
      const release = publishConditions(conditions({ locale: 'fr' }));
      await Promise.resolve();
      stop();
      stopOther();
      release();
      await Promise.resolve();

      expect(heard).toEqual(['fr']);
      expect(heardByOther).toEqual(['fr']);
    });

    it('keeps a function listening when another registration of it stops', async () => {
      setUpWithoutLocale({});
      const heard = vi.fn();
      const stopFirst = onLocaleChange(heard);
      const stopSecond = onLocaleChange(heard);
      stopFirst();

      const release = publishConditions(conditions({ locale: 'fr' }));
      await Promise.resolve();
      stopSecond();
      release();

      expect(heard).toHaveBeenCalledTimes(1);
    });

    it('tells a listener that started listening between a publish and its release', async () => {
      setUpWithoutLocale({});
      const release = publishConditions(conditions({ locale: 'fr' }));
      let published: string | undefined = readPublishedConditions()?.locale;
      const stop = onLocaleChange(() => {
        published = readPublishedConditions()?.locale;
      });
      release();
      await Promise.resolve();
      stop();

      expect(published).toBeUndefined();
    });
  });
});
