// @vitest-environment jsdom
import type { Content } from '@generaltranslation/format';
import { hashSource } from 'generaltranslation/id';
import { msg, type M } from 'gt-i18n';
import {
  act,
  Profiler,
  startTransition,
  Suspense,
  use,
  useEffect,
  useId,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GTSegment, T, Var } from '@generaltranslation/react-core/components';
import {
  useGT,
  useLocale,
  useMessages,
  useRegion,
  useSetLocale,
  useSetRegion,
} from '@generaltranslation/react-core/hooks';
import {
  getCurrentMessages,
  getGT,
  getI18nConfig,
  getMessages,
  getReactI18nCache,
  getTranslationsSnapshot,
  onCurrentMessagesChange,
} from '@generaltranslation/react-core/pure';
import { getCookieValue } from '../../condition-store/cookies';
import { createOrUpdateBrowserConditionStore } from '../../condition-store/createBrowserConditionStore';
import { initializeGTSRAClient } from '../../setup/initializeGTSRAClient';
import { GTProvider } from '../GTProvider.client';
import { GTProvider as ServerGTProvider } from '../GTProvider.server';

// Counts the hashes, which are a SHA-256 each, without changing them.
vi.mock('generaltranslation/id', async (importOriginal) => {
  const id = await importOriginal<typeof import('generaltranslation/id')>();
  return { ...id, hashSource: vi.fn(id.hashSource) };
});

const key = hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' });
const name = 'Bo';
const greeting = msg`Hello, ${{ name }}!`;
const button = msg({ context: 'button' })`Save`;
const greetingKey = typeof greeting === 'string' ? '' : greeting.$_hash;
const buttonKey = typeof button === 'string' ? '' : button.$_hash;
const catalogs: Record<string, Record<string, Content>> = {
  de: {
    [key]: 'Speichern',
    [greetingKey]: ['Hallo, ', ['name'], '!'],
    [buttonKey]: 'Sichern',
  },
  es: { [key]: 'Guardar' },
  fr: {
    [key]: 'Enregistrer',
    [greetingKey]: ['Bonjour, ', ['name'], ' !'],
    [buttonKey]: 'Valider',
  },
};

let setLocale: ReturnType<typeof useSetLocale>;
let setRegion: ReturnType<typeof useSetRegion>;

function Probe() {
  const t = useGT();
  setLocale = useSetLocale();
  setRegion = useSetRegion();
  return <output>{`${useLocale()}:${useRegion()}:${t`Save`}`}</output>;
}

function Fallback() {
  return (
    <>
      {useLocale()}:<T>Loading</T>
    </>
  );
}

describe('GTProvider without translations', () => {
  let root: Root;
  let container: HTMLDivElement;
  let release: Map<string, () => void>;
  // Loads `de` at once and any other locale when the test releases it.
  const loadTranslations = vi.fn(async (locale: string) => {
    if (locale !== 'de') {
      await new Promise<void>((resolve) => release.set(locale, resolve));
    }
    return catalogs[locale] ?? {};
  });
  const shown = () => container.textContent;
  const savedLocale = () =>
    getCookieValue({ cookieName: 'generaltranslation.locale' });
  const loading = (locale: string) =>
    vi.waitFor(() => expect(release.has(locale)).toBe(true));
  const finish = (locale: string) => act(async () => release.get(locale)!());

  async function render(
    props: { locale?: string; region?: string } = {},
    children: ReactNode = null
  ) {
    await act(async () => {
      root.render(
        <GTProvider {...props} fallback={<Fallback />}>
          <Probe />
          {children}
        </GTProvider>
      );
    });
  }

  beforeEach(() => {
    Reflect.deleteProperty(
      Reflect.get(globalThis, '__generaltranslation'),
      'i18n'
    );
    release = new Map();
    loadTranslations.mockClear();
    initializeGTSRAClient({
      defaultLocale: 'en',
      locales: ['en', 'de', 'es', 'fr'],
      loadTranslations,
    });
    document.cookie = 'generaltranslation.locale=de;path=/';
    document.documentElement.lang = '';
    container = document.createElement('div');
    root = createRoot(container);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    for (const cookie of document.cookie.split(';')) {
      document.cookie = `${cookie.split('=')[0].trim()}=;max-age=0;path=/`;
    }
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('shows the fallback inside GT, then the visitor’s locale with its translations loaded', async () => {
    act(() => {
      root.render(
        <GTProvider fallback={<Fallback />}>
          <Probe />
        </GTProvider>
      );
    });
    expect(shown()).toBe('de:Loading');

    await act(async () => {});

    expect(shown()).toBe('de:undefined:Speichern');
    expect(document.documentElement.lang).toBe('de');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('hashes nothing to render the default locale through its hooks and <T>', async () => {
    function Messages() {
      const t = useGT();
      const m = useMessages();
      return (
        <>
          {t`Save`}|{t`Hello, ${{ name }}!`}|{m('Close')}|<T>Plain</T>|
          <T>
            Hi <Var>{name}</Var>
          </T>
        </>
      );
    }
    vi.mocked(hashSource).mockClear();

    await act(async () => {
      root.render(
        <GTProvider locale='en'>
          <Messages />
        </GTProvider>
      );
    });

    expect(shown()).toBe('Save|Hello, Bo!|Close|Plain|Hi Bo');
    expect(getCurrentMessages()!('Close')).toBe('Close');
    expect((await getGT())`Save`).toBe('Save');
    expect((await getMessages())('Close')).toBe('Close');
    expect(hashSource).not.toHaveBeenCalled();
  });

  it('hashes nothing for <T> when i18n is disabled on a translated locale', async () => {
    vi.mocked(hashSource).mockClear();

    await act(async () => {
      root.render(
        <GTProvider locale='de' enableI18n={false}>
          <T>Save</T>|
          <T>
            Hi <Var>{name}</Var>
          </T>
        </GTProvider>
      );
    });

    expect(shown()).toBe('Save|Hi Bo');
    expect(hashSource).not.toHaveBeenCalled();
  });

  it.each([
    ['the default locale', 'en', async () => {}, 'en:undefined:Save'],
    [
      'a locale preloaded with getTranslationsSnapshot()',
      'de',
      () => getTranslationsSnapshot('de'),
      'de:undefined:Speichern',
    ],
    [
      'a locale loaded as empty',
      'es',
      () => {
        loadTranslations.mockResolvedValueOnce({});
        return getTranslationsSnapshot('es');
      },
      'es:undefined:Save',
    ],
    [
      'a locale whose loader resolved nothing',
      'es',
      () => {
        loadTranslations.mockResolvedValueOnce(undefined as never);
        return getTranslationsSnapshot('es');
      },
      'es:undefined:Save',
    ],
  ])(
    'renders its children in the first commit for %s',
    async (_, locale, preload, expected) => {
      document.cookie = `generaltranslation.locale=${locale};path=/`;
      await preload();

      act(() => {
        root.render(
          <GTProvider fallback={<Fallback />}>
            <Probe />
          </GTProvider>
        );
      });

      expect(shown()).toBe(expected);
    }
  );

  it('mounts a preloaded locale in one commit, and still saves it when it is chosen', async () => {
    await getTranslationsSnapshot('de');
    const onRender = vi.fn();

    await act(async () => {
      root.render(
        <Profiler id='provider' onRender={onRender}>
          <GTProvider fallback={<Fallback />}>
            <Probe />
          </GTProvider>
        </Profiler>
      );
    });

    expect(onRender.mock.calls.map(([, phase]) => phase)).toEqual(['mount']);
    document.cookie = 'generaltranslation.locale=;max-age=0;path=/';
    await act(async () => setLocale('de'));
    expect(savedLocale()).toBe('de');
  });

  it('shows the fallback first for a locale that only a provider given translations put in the cache', async () => {
    await act(async () => {
      root.render(
        <GTProvider locale='fr' translations={{ fr: catalogs.fr }}>
          <i />
        </GTProvider>
      );
    });

    act(() => {
      root.render(
        <GTProvider locale='fr' fallback={<Fallback />}>
          <Probe />
        </GTProvider>
      );
    });

    expect(shown()).toBe('fr:Loading');
  });

  it('renders the fallback on the server, in the default locale', () => {
    expect(
      renderToString(
        <ServerGTProvider fallback={<Fallback />}>
          <Probe />
        </ServerGTProvider>
      ).replace(/<!-- -->/g, '')
    ).toBe('en:Loading');
  });

  it('hydrates what the server rendered, then turns to what the visitor saved', async () => {
    document.cookie = 'generaltranslation.region=CA;path=/';
    container = document.createElement('div');
    container.innerHTML = renderToString(
      <ServerGTProvider fallback={<Fallback />}>
        <Probe />
      </ServerGTProvider>
    );
    const onRecoverableError = vi.fn();

    await act(async () => {
      root = hydrateRoot(
        container,
        <GTProvider fallback={<Fallback />}>
          <Probe />
        </GTProvider>,
        { onRecoverableError }
      );
    });

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(shown()).toBe('de:CA:Speichern');
  });

  it.each([
    [
      'translations a provider was given',
      'fr',
      async () => getReactI18nCache().updateTranslations({ fr: catalogs.fr }),
    ],
    ['loaded translations', 'de', () => getTranslationsSnapshot('de')],
    ['the default locale', 'en', async () => {}],
  ])(
    'hydrates a fallback as source text with the server’s IDs, whatever the server had cached: %s',
    async (_, locale, cache) => {
      function SourceFallback() {
        const t = useGT();
        return `${useLocale()}:${useRegion() ?? 'none'}:${t`Save`}:${useId()}`;
      }
      await cache();
      const provider = (Provider: typeof GTProvider) => (
        <Provider locale={locale} region='' fallback={<SourceFallback />}>
          <Probe />
        </Provider>
      );
      container = document.createElement('div');
      container.innerHTML = renderToString(provider(ServerGTProvider));
      expect(container.textContent).toMatch(
        new RegExp(`^${locale}:none:Save:`)
      );
      const onRecoverableError = vi.fn();

      await act(async () => {
        root = hydrateRoot(container, provider(GTProvider), {
          onRecoverableError,
        });
      });

      expect(onRecoverableError).not.toHaveBeenCalled();
    }
  );

  it('leaves the document’s language to the outer provider, from its fallback on', async () => {
    act(() => {
      root.render(
        <GTProvider fallback={<Fallback />}>
          <Probe />
          <GTProvider locale='fr'>
            <i />
          </GTProvider>
        </GTProvider>
      );
    });
    expect(document.documentElement.lang).toBe('de');

    await act(async () => {});
    await loading('fr');
    await finish('fr');

    expect(document.documentElement.lang).toBe('de');
  });

  it('does not warn about a load that fails after the provider has gone', async () => {
    let fail!: (error: Error) => void;
    loadTranslations.mockReturnValueOnce(
      new Promise((_, reject) => (fail = reject))
    );
    await render();

    await act(async () => root.render(null));
    await act(async () => fail(new Error('offline')));

    expect(console.warn).not.toHaveBeenCalled();
  });

  it('reads the enableI18n cookie as the browser condition store does', async () => {
    document.cookie = `${getI18nConfig().getEnableI18nCookieName()}=0;path=/`;

    await render();

    expect(shown()).toBe('de:undefined:Save');
  });

  it('changes locale in place, keeping the current one on screen until the next has loaded', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    await render();

    act(() => setLocale('fr'));
    await loading('fr');
    expect(shown()).toBe('de:undefined:Speichern');
    expect(savedLocale()).toBe('de');

    await finish('fr');

    expect(shown()).toBe('fr:undefined:Enregistrer');
    expect(savedLocale()).toBe('fr');
    expect(document.documentElement.lang).toBe('fr');
    expect(reload).not.toHaveBeenCalled();
  });

  it('keeps the locale on screen when the next one fails to load, and loads it when it is chosen again', async () => {
    await render();
    loadTranslations.mockRejectedValueOnce(new Error('offline'));

    await act(async () => setLocale('fr'));
    expect(shown()).toBe('de:undefined:Speichern');
    expect(savedLocale()).toBe('de');
    expect(console.warn).toHaveBeenCalledOnce();

    act(() => setLocale('fr'));
    await loading('fr');
    await finish('fr');
    expect(shown()).toBe('fr:undefined:Enregistrer');
  });

  it('loads a locale prop that failed to load again only when that locale is chosen again', async () => {
    await render({ locale: 'de' });
    loadTranslations.mockRejectedValueOnce(new Error('offline'));
    await render({ locale: 'fr' });
    expect(shown()).toBe('de:undefined:Speichern');

    // The app keeps its prop, so the screen does not turn to a locale the visitor did not choose.
    await act(async () => setLocale('es'));
    expect(loadTranslations).toHaveBeenCalledTimes(2);

    act(() => setLocale('fr'));
    await loading('fr');
    await finish('fr');

    expect(shown()).toBe('fr:undefined:Enregistrer');
    expect(savedLocale()).toBe('de');
  });

  it('asks for no translation of a fallback under dev hot reload: it renders source text on purpose', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    initializeGTSRAClient({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      loadTranslations,
      apiKey: 'gtx-dev-test',
      projectId: 'test-project',
    });
    const translate = vi
      .spyOn(getReactI18nCache(), 'lookupTranslationWithFallback')
      .mockResolvedValue(undefined);
    // As in an app that loads both builds of the package: the provider from one, the hooks from the other.
    vi.resetModules();
    const otherBuild = {
      ...(await import('@generaltranslation/react-core/hooks')),
      ...(await import('@generaltranslation/react-core/components')),
    };
    function SourceFallback() {
      const t = otherBuild.useGT();
      return (
        <>
          {t`Save`}:<otherBuild.T>Loading</otherBuild.T>
        </>
      );
    }
    const provider = (Provider: typeof GTProvider) => (
      <Provider locale='fr' fallback={<SourceFallback />} />
    );

    renderToString(provider(ServerGTProvider));
    await act(async () => root.render(provider(GTProvider)));
    await loading('fr');

    expect(shown()).toBe('Save:Loading');
    expect(translate).not.toHaveBeenCalled();
  });

  it('renders the source when the first locale fails to load, and its translations once choosing it again loads them', async () => {
    loadTranslations.mockRejectedValueOnce(new Error('offline'));

    await render();
    expect(shown()).toBe('de:undefined:Save');

    await act(async () => setLocale('de'));
    expect(shown()).toBe('de:undefined:Speichern');
  });

  it('drops a load the visitor has chosen past, before that choice has rendered', async () => {
    await render();
    act(() => setLocale('fr'));
    await loading('fr');
    loadTranslations.mockRejectedValueOnce(new Error('offline'));

    await act(async () => {
      setLocale('es');
      release.get('fr')!();
      await new Promise((resolve) => setTimeout(resolve));
    });

    expect(shown()).toBe('de:undefined:Speichern');
    expect(savedLocale()).toBe('de');
  });

  it.each([
    ['takes control with the locale that was loading', () => 'fr'],
    ['accepts the choice at once', (requested: string) => requested],
  ])(
    'shows the locale once it loads when the app %s, inside onLocaleRequest',
    async (_, decide) => {
      document.cookie = 'generaltranslation.locale=fr;path=/';
      function Chooser() {
        setLocale = useSetLocale();
        return 'Loading';
      }
      function App() {
        const [locale, setControlled] = useState<string>();
        return (
          <GTProvider
            locale={locale}
            onLocaleRequest={(requested) =>
              flushSync(() => setControlled(decide(requested)))
            }
            fallback={<Chooser />}
          >
            <Probe />
          </GTProvider>
        );
      }
      await act(async () => root.render(<App />));
      await loading('fr');
      const chosen = decide('es');

      await act(async () => setLocale('es'));
      if (chosen !== 'fr') await loading(chosen);
      await finish(chosen);

      expect(shown()).toBe(`${chosen}:undefined:${catalogs[chosen][key]}`);
    }
  );

  it('keeps its translations when a provider inside it is given another translation of the same message', async () => {
    const tree = (nested?: boolean) => (
      <GTProvider fallback={<Fallback />}>
        <Probe />
        {nested && (
          <GTProvider locale='de' translations={{ de: { [key]: 'Sichern' } }}>
            <i />
          </GTProvider>
        )}
      </GTProvider>
    );
    await act(async () => root.render(tree()));
    expect(shown()).toBe('de:undefined:Speichern');

    await act(async () => root.render(tree(true)));
    await act(async () => root.render(tree()));
    expect(shown()).toBe('de:undefined:Speichern');

    // Also after it has shown another locale and come back.
    act(() => setLocale('fr'));
    await loading('fr');
    await finish('fr');
    await act(async () => setLocale('de'));

    expect(shown()).toBe('de:undefined:Speichern');
  });

  it('loads a locale itself, though a provider inside it was given part of that locale', async () => {
    const tree = (nested?: boolean) => (
      <GTProvider fallback={<Fallback />}>
        <Probe />
        {nested && (
          <GTProvider locale='fr' translations={{ fr: {} }}>
            <i />
          </GTProvider>
        )}
      </GTProvider>
    );
    await act(async () => root.render(tree(true)));
    await act(async () => root.render(tree()));

    act(() => setLocale('fr'));
    await loading('fr');
    await finish('fr');

    expect(shown()).toBe('fr:undefined:Enregistrer');
  });

  it('leaves the cache to a provider inside it, which reads its own translation there after its next ones lack it', async () => {
    function Label() {
      const t = useGT();
      return <i>{t`Save`}</i>;
    }
    const tree = (inner: typeof catalogs) => (
      <GTProvider fallback={<Fallback />}>
        <Probe />
        <GTProvider locale='de' translations={inner}>
          <Label />
        </GTProvider>
      </GTProvider>
    );
    await act(async () => root.render(tree({ de: { [key]: 'Sichern' } })));
    act(() => setLocale('fr'));
    await loading('fr');
    await finish('fr');
    await act(async () => root.render(tree({ de: {} })));

    await act(async () => setLocale('de'));
    await act(async () => root.render(tree({ de: {} })));

    expect(shown()).toBe('de:undefined:SpeichernSichern');
  });

  it('keeps a translation a provider inside another was given, when its next translations lack it', async () => {
    function Label() {
      const t = useGT();
      return <i>{t`Save`}</i>;
    }
    const tree = (inner: typeof catalogs) => (
      <GTProvider locale='fr' translations={{ fr: {} }}>
        <GTProvider locale='fr' translations={inner}>
          <Label />
        </GTProvider>
      </GTProvider>
    );
    await act(async () => root.render(tree({ fr: catalogs.fr })));
    expect(shown()).toBe('Enregistrer');

    // As after a refresh whose load of the catalog failed on the server.
    await act(async () => root.render(tree({ fr: {} })));

    expect(shown()).toBe('Enregistrer');
  });

  it('loads only the chosen locale when the app renders at once inside onLocaleRequest', async () => {
    function App() {
      const [, setPicked] = useState<string>();
      return (
        <GTProvider
          onLocaleRequest={(requested) => flushSync(() => setPicked(requested))}
          fallback={<Fallback />}
        >
          <Probe />
        </GTProvider>
      );
    }
    await act(async () => root.render(<App />));
    loadTranslations.mockRejectedValueOnce(new Error('offline'));
    await act(async () => setLocale('fr'));

    await act(async () => setLocale('es'));
    await loading('es');

    expect(loadTranslations.mock.calls.map(([locale]) => locale)).toEqual([
      'de',
      'fr',
      'es',
    ]);
  });

  it('gives the document the language of the source text while i18n is off', async () => {
    await act(async () => {
      root.render(
        <GTProvider locale='fr' enableI18n={false}>
          <Probe />
        </GTProvider>
      );
    });
    await loading('fr');
    await finish('fr');

    expect(shown()).toBe('fr:undefined:Save');
    expect(document.documentElement.lang).toBe('en');
  });

  it('ends on the locale chosen last when two loads finish out of order', async () => {
    await render();
    act(() => setLocale('fr'));
    await loading('fr');
    act(() => setLocale('es'));
    await loading('es');

    await finish('es');
    await finish('fr');

    expect(shown()).toBe('es:undefined:Guardar');
    expect(savedLocale()).toBe('es');
  });

  it('keeps a locale change that is loading when the region changes', async () => {
    await render();
    act(() => setLocale('fr'));
    await loading('fr');

    act(() => setRegion('CA'));
    expect(shown()).toBe('de:CA:Speichern');
    await finish('fr');

    expect(shown()).toBe('fr:CA:Enregistrer');
  });

  it('changes nothing through a setter kept from before its prop was given', async () => {
    await render();
    const earlierSetRegion = setRegion;
    await render({ region: 'US' });

    await act(async () => earlierSetRegion('CA'));
    expect(shown()).toBe('de:US:Speichern');

    await render();
    expect(shown()).toBe('de:undefined:Speichern');
  });

  it('changes nothing through a setter that a child calls as its prop is given', async () => {
    function SetsRegionOnMount() {
      const setRegionOnMount = useSetRegion();
      useEffect(() => setRegionOnMount('CA'), [setRegionOnMount]);
      return null;
    }
    await render();

    await act(async () => {
      root.render(
        <GTProvider region='US' fallback={<Fallback />}>
          <Probe />
          <SetsRegionOnMount />
        </GTProvider>
      );
    });
    await render();

    expect(shown()).toBe('de:undefined:Speichern');
  });

  it('reads an empty region as none', async () => {
    await render({ region: '' });
    expect(shown()).toBe('de:undefined:Speichern');

    await render();
    await act(async () => setRegion(''));
    expect(shown()).toBe('de:undefined:Speichern');
  });

  it('follows a locale prop, and saves nothing when its setter is called', async () => {
    await render({ locale: 'fr' });
    expect(shown()).toBe('fr:Loading');
    await finish('fr');
    expect(shown()).toBe('fr:undefined:Enregistrer');

    await act(async () => setLocale('es'));
    expect(shown()).toBe('fr:undefined:Enregistrer');
    expect(savedLocale()).toBe('de');

    await render({ locale: 'de' });
    expect(shown()).toBe('de:undefined:Speichern');
  });

  it('loads a locale whose alias is the name of a property every object has', async () => {
    initializeGTSRAClient({
      defaultLocale: 'en',
      locales: ['en', 'toString'],
      customMapping: { toString: { code: 'de' } },
      loadTranslations,
    });
    document.cookie = 'generaltranslation.locale=toString;path=/';
    loadTranslations.mockResolvedValueOnce(catalogs.de);

    await render();

    expect(shown()).toBe('toString:undefined:Speichern');
  });

  describe('a locale that needs no load', () => {
    const texts: Record<string, string> = {
      en: 'Save',
      de: 'Speichern',
      fr: 'Enregistrer',
    };
    // What each commit shows: the locale the app renders with, then GT's.
    const commits: string[] = [];
    function Commit({ appLocale }: { appLocale?: string }) {
      const t = useGT();
      const commit = `${appLocale}>${useLocale()}:${t`Save`}`;
      useLayoutEffect(() => {
        commits.push(commit);
      });
      return null;
    }

    beforeEach(() => {
      commits.length = 0;
    });

    it.each([
      ['the default locale', ['en']],
      ['a locale loaded outside the provider', ['fr']],
      ['a locale the provider showed before', ['en', 'de']],
    ])(
      'follows a locale prop to %s in the commit that changes the prop',
      async (_, path) => {
        loadTranslations.mockResolvedValueOnce(catalogs.fr);
        await getTranslationsSnapshot('fr');
        const show = (locale: string) =>
          act(async () => {
            root.render(
              <GTProvider locale={locale}>
                <Commit appLocale={locale} />
              </GTProvider>
            );
          });
        await show('de');
        commits.length = 0;

        for (const locale of path) await show(locale);

        expect(commits).toEqual(
          path.map((locale) => `${locale}>${locale}:${texts[locale]}`)
        );
      }
    );

    it('changes to a locale the provider holds and to the default locale in one commit each, and saves them', async () => {
      await render({}, <Commit />);
      act(() => setLocale('fr'));
      await loading('fr');
      await finish('fr');
      commits.length = 0;

      act(() => setLocale('de'));
      expect(savedLocale()).toBe('de');
      act(() => setLocale('en'));
      expect(savedLocale()).toBe('en');

      expect(commits).toEqual(['undefined>de:Speichern', 'undefined>en:Save']);
    });

    it('shows the translations of a locale whose load failed in the commit that chooses it again, once they were loaded outside the provider', async () => {
      loadTranslations.mockRejectedValueOnce(new Error('offline'));
      await render();
      expect(shown()).toBe('de:undefined:Save');
      await getTranslationsSnapshot('de');

      act(() => setLocale('de'));

      expect(shown()).toBe('de:undefined:Speichern');
    });

    it('keeps the locale on screen and the saved one when a render comes before a choice made in a transition, though the load that choice dropped has finished', async () => {
      await render();
      act(() => setLocale('fr'));
      await loading('fr');
      let between = '';

      await act(async () => {
        startTransition(() => setLocale('es'));
        release.get('fr')!();
        await new Promise((resolve) => setTimeout(resolve));
        flushSync(() => setRegion('CA'));
        between = `${shown()}|${savedLocale()}`;
      });

      expect(between).toBe('de:CA:Speichern|de');
      expect(shown()).toBe('de:CA:Speichern');
    });

    it('shows a locale loaded outside the provider once hydration is over, without loading it', async () => {
      document.cookie = 'generaltranslation.locale=fr;path=/';
      loadTranslations.mockResolvedValueOnce(catalogs.fr);
      await getTranslationsSnapshot('fr');
      container = document.createElement('div');
      container.innerHTML = renderToString(
        <ServerGTProvider fallback={<Fallback />}>
          <Probe />
        </ServerGTProvider>
      );

      act(() => {
        root = hydrateRoot(
          container,
          <GTProvider fallback={<Fallback />}>
            <Probe />
          </GTProvider>
        );
      });

      expect(shown()).toBe('fr:undefined:Enregistrer');
      expect(loadTranslations).toHaveBeenCalledOnce();
    });

    it('gives the document its language and direction before the layout effects below the provider run', async () => {
      initializeGTSRAClient({
        defaultLocale: 'en',
        locales: ['en', 'ar'],
        loadTranslations,
      });
      loadTranslations.mockResolvedValueOnce({});
      await getTranslationsSnapshot('ar');
      const seen: string[] = [];
      function Reader() {
        const locale = useLocale();
        useLayoutEffect(() => {
          const { lang, dir } = document.documentElement;
          seen.push(`${locale}:${lang}:${dir}`);
        }, [locale]);
        return null;
      }
      const show = (locale: string) =>
        act(async () => {
          root.render(
            <GTProvider locale={locale}>
              <Reader />
            </GTProvider>
          );
        });

      await show('ar');
      await show('en');

      expect(seen).toEqual(['ar:ar:rtl', 'en:en:ltr']);
    });
  });

  it('tells the app which locale was chosen, which is all a choice does under a locale prop', async () => {
    const onLocaleRequest = vi.fn();
    await act(async () => {
      root.render(
        <GTProvider locale='de' onLocaleRequest={onLocaleRequest}>
          <Probe />
        </GTProvider>
      );
    });

    await act(async () => setLocale('fr-FR'));

    expect(onLocaleRequest).toHaveBeenCalledExactlyOnceWith('fr');
    expect(shown()).toBe('de:undefined:Speichern');
  });

  it('renders translations it is given at once, without loading any', async () => {
    await act(async () => {
      root.render(
        <GTProvider locale='fr' translations={{ fr: catalogs.fr }}>
          <Probe />
        </GTProvider>
      );
    });

    expect(shown()).toBe('fr:undefined:Enregistrer');
    expect(loadTranslations).not.toHaveBeenCalled();
  });
  describe('getGT() and getMessages()', () => {
    const notified: string[] = [];
    // As a notification service started by a component would.
    function Notifier() {
      const locale = useLocale();
      useEffect(() => {
        void getMessages().then((m) => notified.push(m('Save')));
      }, [locale]);
      return null;
    }

    beforeEach(() => {
      notified.length = 0;
    });

    it('give a child’s effect the locale on screen, when it mounts and after a change', async () => {
      await render({}, <Notifier />);
      expect(notified).toEqual(['Speichern']);

      act(() => setLocale('fr'));
      await loading('fr');
      expect((await getGT())`Save`).toBe('Speichern');
      await finish('fr');
      expect(notified).toEqual(['Speichern', 'Enregistrer']);
    });

    it('answer a child’s first effect under a provider that is given its translations', async () => {
      await act(async () => {
        root.render(
          <GTProvider locale='fr' translations={{ fr: catalogs.fr }}>
            <Probe />
            <Notifier />
          </GTProvider>
        );
      });

      expect(notified).toEqual(['Enregistrer']);
      expect((await getGT())`Save`).toBe('Enregistrer');
      expect(loadTranslations).not.toHaveBeenCalled();
    });

    it('read the translations the outer provider holds, whatever another provider wrote to the cache', async () => {
      const outer = { fr: { [key]: 'Outer' } };
      const tree = (nested?: ReactNode) => (
        <GTProvider locale='fr' translations={outer}>
          <Probe />
          {nested}
        </GTProvider>
      );
      await act(async () => root.render(tree()));
      // A provider mounted later, for part of the page, with another translation of the same message.
      await act(async () =>
        root.render(
          tree(
            <GTProvider locale='fr' translations={{ fr: { [key]: 'Inner' } }}>
              <i />
            </GTProvider>
          )
        )
      );

      expect(shown()).toBe('fr:undefined:Outer');
      expect((await getGT())`Save`).toBe('Outer');
      expect((await getMessages())('Save')).toBe('Outer');
    });

    it('do not count the entries of a translated locale’s catalog', async () => {
      const fr = { [key]: 'Enregistrer' };
      await act(async () => {
        root.render(
          <GTProvider locale='fr' translations={{ fr }}>
            <Probe />
          </GTProvider>
        );
      });
      const keys = vi.spyOn(Object, 'keys');

      expect((await getGT())`Save`).toBe('Enregistrer');
      expect((await getMessages())('Save')).toBe('Enregistrer');
      expect(getCurrentMessages()!('Save')).toBe('Enregistrer');
      expect(keys.mock.calls.filter(([counted]) => counted === fr)).toEqual([]);
    });

    it('keep the lookup they were called with when GT is set up again with another default while they load', async () => {
      const mount = (fr: Record<string, Content>) =>
        act(async () => {
          root.render(
            <GTProvider locale='fr' translations={{ fr }}>
              <Probe />
            </GTProvider>
          );
        });
      await mount({ [key]: 'Enregistrer' });
      // The cache keeps the translation the provider no longer holds.
      await mount({});
      const pending = Promise.all([getGT(), getMessages()]);
      initializeGTSRAClient({
        defaultLocale: 'fr',
        locales: ['fr', 'en'],
        loadTranslations,
      });
      const [t, m] = await pending;

      expect(t`Save`).toBe('Enregistrer');
      expect(m('Save')).toBe('Enregistrer');
    });

    it('do not count a catalog that a provider with translation turned off never reads', async () => {
      await act(async () => {
        root.render(
          <GTProvider
            locale='fr'
            enableI18n={false}
            translations={{ fr: { [key]: 'Enregistrer' } }}
          >
            <Probe />
          </GTProvider>
        );
      });
      const keys = vi.spyOn(Object, 'keys');
      const [t, m] = await Promise.all([getGT(), getMessages()]);
      const counted = keys.mock.calls.filter(([catalog]) => key in catalog);
      keys.mockRestore();

      expect(counted).toEqual([]);
      expect(t`Save`).toBe('Save');
      expect(m('Save')).toBe('Save');
    });

    it('read an entry the provider was given for the default locale, as its hooks do', async () => {
      await act(async () => {
        root.render(
          <GTProvider
            locale='en'
            translations={{ en: { [key]: 'Save changes' } }}
          >
            <Probe />
          </GTProvider>
        );
      });

      expect(shown()).toBe('en:undefined:Save changes');
      expect((await getGT())`Save`).toBe('Save changes');
      expect((await getMessages())('Save')).toBe('Save changes');
    });

    it('answer for the outer provider, and for none once it has unmounted', async () => {
      const nested = (
        <GTProvider locale='fr' translations={{ fr: catalogs.fr }}>
          <i />
        </GTProvider>
      );
      await render({}, nested);
      expect((await getMessages())('Save')).toBe('Speichern');

      await render();
      expect((await getMessages())('Save')).toBe('Speichern');

      await act(async () => root.render(null));
      await expect(getGT()).rejects.toThrow('before it has been initialized');
    });

    it('leave the browser condition store for the browser to create', async () => {
      await render();

      const conditionStore = createOrUpdateBrowserConditionStore({});

      expect(conditionStore.getLocale()).toBe('de');
    });
  });

  describe('getCurrentMessages()', () => {
    const sample = (m: M) => [
      m('Save'),
      m(greeting),
      m(greeting, { name: 'Al' }),
      m(button),
    ];
    let rendered: string[] = [];
    function MessagesProbe() {
      rendered = sample(useMessages());
      return null;
    }

    it('is undefined before a provider mounts and once it has unmounted', async () => {
      expect(getCurrentMessages()).toBeUndefined();

      await render();
      expect(getCurrentMessages()?.('Save')).toBe('Speichern');

      await act(async () => root.render(null));
      expect(getCurrentMessages()).toBeUndefined();
    });

    it.each([
      [
        'loads its own translations',
        <GTProvider>
          <MessagesProbe />
        </GTProvider>,
        ['Speichern', 'Hallo, Bo!', 'Hallo, Al!', 'Sichern'],
      ],
      [
        'is given its translations',
        <GTProvider locale='fr' translations={{ fr: catalogs.fr }}>
          <MessagesProbe />
        </GTProvider>,
        ['Enregistrer', 'Bonjour, Bo !', 'Bonjour, Al !', 'Valider'],
      ],
      [
        'is given an entry for the default locale',
        <GTProvider
          locale='en'
          translations={{ en: { [key]: 'Save changes' } }}
        >
          <MessagesProbe />
        </GTProvider>,
        ['Save changes', 'Hello, Bo!', 'Hello, Al!', 'Save'],
      ],
      [
        'has translation turned off',
        <GTProvider enableI18n={false}>
          <MessagesProbe />
        </GTProvider>,
        ['Save', 'Hello, Bo!', 'Hello, Al!', 'Save'],
      ],
    ])(
      'renders as useMessages() does under a provider that %s',
      async (_, tree, expected) => {
        await act(async () => root.render(tree));

        expect(rendered).toEqual(expected);
        expect(sample(getCurrentMessages()!)).toEqual(expected);
      }
    );

    it('renders the source while a provider shows its fallback, whatever the cache holds', async () => {
      getReactI18nCache().updateTranslations({ fr: catalogs.fr });
      await render({ locale: 'fr' });
      expect(shown()).toBe('fr:Loading');

      expect(getCurrentMessages()!('Save')).toBe('Save');
    });

    it('answers in the locale on screen while the next loads, and in the next from the commit that shows it', async () => {
      const seen: string[] = [];
      function Reader() {
        const locale = useLocale();
        useLayoutEffect(() => {
          seen.push(`${locale}:${getCurrentMessages()!('Save')}`);
        }, [locale]);
        return (
          <button
            onClick={() => seen.push(`click:${getCurrentMessages()!('Save')}`)}
          />
        );
      }
      const click = () => act(() => container.querySelector('button')!.click());
      document.body.append(container);
      await render({}, <Reader />);

      act(() => setLocale('fr'));
      await loading('fr');
      click();
      await finish('fr');
      click();

      expect(seen).toEqual([
        'de:Speichern',
        'click:Speichern',
        'fr:Enregistrer',
        'click:Enregistrer',
      ]);
      container.remove();
    });

    it('tells a listener once each time its answer changes, with the new answer in place', async () => {
      const seen: (string | undefined)[] = [];
      const stop = onCurrentMessagesChange(() =>
        seen.push(getCurrentMessages()?.('Save'))
      );

      await render();
      act(() => setLocale('fr'));
      await loading('fr');
      await finish('fr');
      await act(async () => root.render(null));

      // The source while the provider showed its fallback, then each locale once, and never undefined between two locales.
      expect(seen).toEqual(['Save', 'Speichern', 'Enregistrer', undefined]);

      stop();
      await render();
      expect(seen).toHaveLength(4);
    });

    it('reports a listener that throws and still tells the others', async () => {
      const failure = new Error('listener failed');
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const heard = vi.fn();
      const stops = [
        onCurrentMessagesChange(() => {
          throw failure;
        }),
        onCurrentMessagesChange(heard),
      ];

      await render({ locale: 'en' });
      stops.forEach((stop) => stop());

      expect(heard).toHaveBeenCalledTimes(1);
      expect(shown()).toBe('en:undefined:Save');
      expect(error.mock.calls).toEqual([[failure]]);
    });

    it('does not call a listener that was stopped before its turn', async () => {
      const heard = vi.fn();
      let stopSecond = () => {};
      const stopFirst = onCurrentMessagesChange(() => stopSecond());
      stopSecond = onCurrentMessagesChange(heard);

      await render({ locale: 'en' });
      stopFirst();

      expect(heard).not.toHaveBeenCalled();
    });

    it('answers for the outer provider of a root, and for the root that rendered last', async () => {
      const nested = (
        <GTProvider locale='fr' translations={{ fr: catalogs.fr }}>
          <i />
        </GTProvider>
      );
      await render({}, nested);
      expect(getCurrentMessages()!('Save')).toBe('Speichern');

      const otherRoot = createRoot(document.createElement('div'));
      await act(async () =>
        otherRoot.render(
          <GTProvider locale='es' translations={{ es: catalogs.es }}>
            <i />
          </GTProvider>
        )
      );
      expect(getCurrentMessages()!('Save')).toBe('Guardar');

      await act(async () => otherRoot.unmount());
      expect(getCurrentMessages()!('Save')).toBe('Speichern');
    });

    it('answers for a provider on screen, not for one Suspense hides', async () => {
      function Suspender({ until }: { until?: Promise<void> }) {
        if (until) use(until);
        return null;
      }
      const fr = { fr: catalogs.fr };
      const de = { de: catalogs.de };
      const tree = (until?: Promise<void>) => (
        <>
          <GTProvider locale='fr' translations={fr}>
            <i />
          </GTProvider>
          <Suspense fallback={null}>
            <GTProvider locale='de' translations={de}>
              <Suspender until={until} />
            </GTProvider>
          </Suspense>
        </>
      );
      const heard: (string | undefined)[] = [];
      const stop = onCurrentMessagesChange(() =>
        heard.push(getCurrentMessages()?.('Save'))
      );
      await act(async () => root.render(tree()));
      expect(getCurrentMessages()!('Save')).toBe('Speichern');

      let resume!: () => void;
      const until = new Promise<void>((resolve) => (resume = resolve));
      await act(async () => root.render(tree(until)));
      expect(getCurrentMessages()!('Save')).toBe('Enregistrer');
      expect((await getMessages())('Save')).toBe('Enregistrer');

      await act(async () => resume());
      expect(getCurrentMessages()!('Save')).toBe('Speichern');
      expect(heard).toEqual(['Speichern', 'Enregistrer', 'Speichern']);
      stop();
    });
  });
});

describe('GTSegment', () => {
  let root: Root | undefined;
  let container: HTMLDivElement;
  const shown = () => container.textContent;

  function SaveAndGreet() {
    const t = useGT();
    const m = useMessages();
    return <output>{`${t`Save`}|${m(greeting)}`}</output>;
  }

  function initialize() {
    Reflect.deleteProperty(
      Reflect.get(globalThis, '__generaltranslation'),
      'i18n'
    );
    initializeGTSRAClient({
      defaultLocale: 'en',
      locales: ['en', 'de', 'fr'],
      loadTranslations: async (locale: string) => catalogs[locale] ?? {},
    });
  }

  beforeEach(() => {
    initialize();
    container = document.createElement('div');
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  });

  afterEach(async () => {
    await act(async () => root?.unmount());
    root = undefined;
    vi.unstubAllGlobals();
  });

  it('adds its translations to the provider’s and an outer segment’s, for its locale only', async () => {
    root = createRoot(container);
    await act(async () => {
      root!.render(
        <GTProvider locale='de' translations={{ de: { [key]: 'Speichern' } }}>
          <SaveAndGreet />
          <GTSegment
            locale='de'
            translations={{ [greetingKey]: catalogs.de[greetingKey] }}
          >
            <SaveAndGreet />
            <GTSegment locale='de' translations={{ [key]: 'Sichern' }}>
              <SaveAndGreet />
            </GTSegment>
            <GTSegment locale='fr' translations={{ [key]: 'Enregistrer' }}>
              <SaveAndGreet />
            </GTSegment>
          </GTSegment>
        </GTProvider>
      );
    });

    expect(
      Array.from(container.querySelectorAll('output'), (o) => o.textContent)
    ).toEqual([
      'Speichern|Hello, Bo!',
      'Speichern|Hallo, Bo!',
      'Sichern|Hallo, Bo!',
      'Speichern|Hallo, Bo!',
    ]);
  });

  it('renders on the server only what a partial provider and its segments hold, so the browser hydrates it', async () => {
    const tree = (Provider: typeof GTProvider | typeof ServerGTProvider) => (
      <Provider locale='de' translations={{ de: {} }} _partialTranslations>
        <GTSegment locale='de' translations={{ [key]: 'Speichern' }}>
          <SaveAndGreet />
        </GTSegment>
      </Provider>
    );
    // A server's cache holds the whole locale once a server component has loaded it.
    await getReactI18nCache().loadTranslations('de');
    container.innerHTML = renderToString(tree(ServerGTProvider));
    expect(shown()).toBe('Speichern|Hello, Bo!');

    initialize();
    const onRecoverableError = vi.fn();
    await act(async () => {
      root = hydrateRoot(container, tree(GTProvider), { onRecoverableError });
    });

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(shown()).toBe('Speichern|Hello, Bo!');
  });

  it('renders in the browser only what a partial provider holds, though a full provider put the whole locale in the cache', async () => {
    root = createRoot(container);
    await act(async () =>
      root!.render(
        <GTProvider locale='de' translations={{ de: catalogs.de }}>
          <SaveAndGreet />
        </GTProvider>
      )
    );
    expect(shown()).toBe('Speichern|Hallo, Bo!');

    await act(async () =>
      root!.render(
        <GTProvider
          key='partial'
          locale='de'
          translations={{ de: {} }}
          _partialTranslations
        >
          <GTSegment locale='de' translations={{ [key]: 'Sichern' }}>
            <SaveAndGreet />
          </GTSegment>
        </GTProvider>
      )
    );

    expect(shown()).toBe('Sichern|Hello, Bo!');
  });

  it('keeps its translations to its children in the browser, so a part that hydrates later renders what the server did', async () => {
    const tree = (later: boolean) => (
      <GTProvider locale='de' translations={{ de: {} }} _partialTranslations>
        <GTSegment locale='de' translations={{ [key]: 'Speichern' }}>
          <SaveAndGreet />
        </GTSegment>
        {later && <SaveAndGreet />}
      </GTProvider>
    );
    root = createRoot(container);
    await act(async () => root!.render(tree(false)));
    await act(async () => root!.render(tree(true)));

    expect(
      Array.from(container.querySelectorAll('output'), (o) => o.textContent)
    ).toEqual(['Speichern|Hello, Bo!', 'Save|Hello, Bo!']);
  });
});
