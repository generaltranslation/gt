// @vitest-environment jsdom
import type { Content } from '@generaltranslation/format';
import { hashSource } from 'generaltranslation/id';
import {
  act,
  Profiler,
  startTransition,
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
import {
  GTSegment,
  InternalGTProvider,
  T,
  Var,
} from '@generaltranslation/react-core/components';
import {
  useGT,
  useLocale,
  useMessages,
  useSetLocale,
} from '@generaltranslation/react-core/hooks';
import {
  getGT,
  getI18nConfig,
  getMessages,
  getReactI18nCache,
  getTranslationsSnapshot,
  I18nStore,
} from '@generaltranslation/react-core/pure';
import {
  getLocale,
  msg,
  n,
  onLocaleChange,
  part,
  plural,
  setLocale as changeLocale,
} from 'gt-i18n';
import { LocaleSelector } from '../../components/LocaleSelector';
import { getCookieValue } from '../../condition-store/cookies';
import { createOrUpdateBrowserConditionStore } from '../../condition-store/createBrowserConditionStore';
import { initializeGTSRAClient } from '../../setup/initializeGTSRAClient';
import { GTProvider } from '../GTProvider.client';
import { m, t } from '../../spa';
import { GTProvider as ServerGTProvider } from '../GTProvider.server';

// Counts the hashes, which are a SHA-256 each, without changing them.
vi.mock('generaltranslation/id', async (importOriginal) => {
  const id = await importOriginal<typeof import('generaltranslation/id')>();
  return { ...id, hashSource: vi.fn(id.hashSource) };
});

const key = hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' });
const name = 'Bo';
type Catalog = Record<string, Content>;
const catalogs: Record<'de' | 'es' | 'fr', Catalog> &
  Partial<Record<string, Catalog>> = {
  de: {
    [key]: 'Speichern',
  },
  es: { [key]: 'Guardar' },
  fr: {
    [key]: 'Enregistrer',
  },
};

let setLocale: ReturnType<typeof useSetLocale>;

function Probe() {
  const t = useGT();
  setLocale = useSetLocale();
  return <output>{`${useLocale()}:${t`Save`}`}</output>;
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
  /** As the app starting: the setup reads what the visitor saved when it creates the condition store. */
  const setUp = () =>
    initializeGTSRAClient({
      defaultLocale: 'en',
      locales: ['en', 'de', 'es', 'fr'],
      loadTranslations,
    });

  async function render(
    props: { locale?: string } = {},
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
    document.cookie = 'generaltranslation.locale=de;path=/';
    setUp();
    document.documentElement.lang = '';
    container = document.createElement('div');
    root = createRoot(container);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    for (const cookie of document.cookie.split(';')) {
      const [cookieName = ''] = cookie.split('=');
      document.cookie = `${cookieName.trim()}=;max-age=0;path=/`;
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

    expect(shown()).toBe('de:Speichern');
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
    expect(hashSource).not.toHaveBeenCalled();
  });

  it.each([
    ['the default locale', 'en', async () => {}, 'en:Save'],
    [
      'a locale preloaded with getTranslationsSnapshot()',
      'de',
      () => getTranslationsSnapshot('de'),
      'de:Speichern',
    ],
    [
      'a locale loaded as empty',
      'es',
      () => {
        loadTranslations.mockResolvedValueOnce({});
        return getTranslationsSnapshot('es');
      },
      'es:Save',
    ],
    [
      'a locale whose loader resolved nothing',
      'es',
      () => {
        loadTranslations.mockResolvedValueOnce(undefined as never);
        return getTranslationsSnapshot('es');
      },
      'es:Save',
    ],
  ])(
    'renders its children in the first commit for %s',
    async (_, locale, preload, expected) => {
      document.cookie = `generaltranslation.locale=${locale};path=/`;
      setUp();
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

  it('mounts a preloaded locale in one commit', async () => {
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
  });

  it('refuses the t and m of gt-react/spa under a provider, whoever gave it its translations', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await render();
    expect(shown()).toBe('de:Speichern');
    // Only an initializeGTSPA() app reloads to change locale; here the hooks are what follow it.
    expect(`${t`Save`}:${m('Save')}`).toBe('Save:Save');

    await act(async () => {
      root.render(
        <GTProvider locale='fr' translations={{ fr: catalogs.fr }}>
          <Probe />
        </GTProvider>
      );
    });
    expect(shown()).toBe('fr:Enregistrer');
    expect(`${getLocale()}:${t`Save`}:${m('Save')}`).toBe('fr:Save:Save');

    expect(error).toHaveBeenCalledTimes(4);
    expect(error).toHaveBeenLastCalledWith(
      expect.stringContaining(
        'only available in an app set up with initializeGTSPA()'
      )
    );
    vi.stubEnv('NODE_ENV', 'development');
    expect(() => t`Save`).toThrow(/initializeGTSPA\(\)/);
    vi.unstubAllEnvs();
    error.mockRestore();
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
    setUp();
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
    expect(shown()).toBe('de:Speichern');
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
        return `${useLocale()}:${t`Save`}:${useId()}`;
      }
      await cache();
      const provider = (Provider: typeof GTProvider) => (
        <Provider locale={locale} fallback={<SourceFallback />}>
          <Probe />
        </Provider>
      );
      container = document.createElement('div');
      container.innerHTML = renderToString(provider(ServerGTProvider));
      expect(container.textContent).toMatch(new RegExp(`^${locale}:Save:`));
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

  it('changes locale in place, keeping the current one on screen until the next has loaded', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    await render();

    act(() => setLocale('fr'));
    await loading('fr');
    expect(shown()).toBe('de:Speichern');
    expect(savedLocale()).toBe('de');

    await finish('fr');

    expect(shown()).toBe('fr:Enregistrer');
    expect(savedLocale()).toBe('fr');
    expect(document.documentElement.lang).toBe('fr');
    expect(reload).not.toHaveBeenCalled();
  });

  it('keeps the locale on screen when the next one fails to load, and loads it when it is chosen again', async () => {
    await render();
    loadTranslations.mockRejectedValueOnce(new Error('offline'));

    await act(async () => setLocale('fr'));
    expect(shown()).toBe('de:Speichern');
    expect(savedLocale()).toBe('de');
    expect(console.warn).toHaveBeenCalledOnce();

    act(() => setLocale('fr'));
    await loading('fr');
    await finish('fr');
    expect(shown()).toBe('fr:Enregistrer');
  });

  it('loads a locale prop that failed to load again only when that locale is chosen again', async () => {
    await render({ locale: 'de' });
    loadTranslations.mockRejectedValueOnce(new Error('offline'));
    await render({ locale: 'fr' });
    expect(shown()).toBe('de:Speichern');

    // The app keeps its prop, so the screen does not turn to a locale the visitor did not choose.
    await act(async () => setLocale('es'));
    expect(loadTranslations).toHaveBeenCalledTimes(2);

    act(() => setLocale('fr'));
    await loading('fr');
    await finish('fr');

    expect(shown()).toBe('fr:Enregistrer');
    expect(savedLocale()).toBe('de');
  });

  it('formats fallback messages in the source locale without changing useLocale', async () => {
    function Files() {
      const t = useGT();
      const messages = useMessages();
      const files = plural(
        { count: 0 },
        { one: part`${n} file`, other: part`${n} files` }
      );
      return [useLocale(), t`${files}`, messages(msg`${files}`)].join(':');
    }

    const fallback = <Files />;
    expect(
      renderToString(<ServerGTProvider locale='fr' fallback={fallback} />)
    ).toBe('fr:0 files:0 files');
    await act(async () =>
      root.render(<GTProvider locale='fr' fallback={fallback} />)
    );
    expect(shown()).toBe('fr:0 files:0 files');
  });

  it('skips store work until a fallback becomes a translated tree', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    initializeGTSRAClient({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      apiKey: 'gtx-dev-test',
      projectId: 'test-project',
    });
    const segment = {
      ...catalogs.fr,
      [hashSource({ source: 'Save', dataFormat: 'JSX' })]: 'Sauver',
    };
    const store = new I18nStore();
    const subscribe = vi.spyOn(store, 'subscribeToTranslationEvents');
    const subscribeToTag = vi.spyOn(store, 'subscribeToTranslate');
    const update = vi.spyOn(store, 'updateTranslations');
    const renderTree = (translations: Record<string, Catalog> | null) =>
      act(async () =>
        root.render(
          <InternalGTProvider
            locale='fr'
            setLocale={vi.fn()}
            i18nStore={store}
            translations={translations}
          >
            <GTSegment locale='fr' translations={segment}>
              <Probe />
              <T>Save</T>
            </GTSegment>
          </InternalGTProvider>
        )
      );
    await renderTree(null);
    expect(shown()).toBe('fr:SaveSave');
    expect(subscribe).not.toHaveBeenCalled();
    expect(subscribeToTag).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();

    await renderTree({});
    expect(shown()).toBe('fr:EnregistrerSauver');
    expect(subscribe).toHaveBeenCalledOnce();
    expect(subscribeToTag).toHaveBeenCalledOnce();

    await renderTree(null);
    expect(shown()).toBe('fr:SaveSave');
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
    expect(shown()).toBe('de:Save');

    await act(async () => setLocale('de'));
    expect(shown()).toBe('de:Speichern');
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

    expect(shown()).toBe('de:Speichern');
    expect(savedLocale()).toBe('de');
  });

  it.each([
    ['takes control with the locale that was loading', () => 'fr'],
    ['accepts the choice at once', (requested: string) => requested],
  ])(
    'shows the locale once it loads when the app %s, inside onLocaleRequest',
    async (_, decide) => {
      document.cookie = 'generaltranslation.locale=fr;path=/';
      setUp();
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

      expect(shown()).toBe(`${chosen}:${catalogs[chosen]?.[key]}`);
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
    expect(shown()).toBe('de:Speichern');

    await act(async () => root.render(tree(true)));
    await act(async () => root.render(tree()));
    expect(shown()).toBe('de:Speichern');

    // Also after it has shown another locale and come back.
    act(() => setLocale('fr'));
    await loading('fr');
    await finish('fr');
    await act(async () => setLocale('de'));

    expect(shown()).toBe('de:Speichern');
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

    expect(shown()).toBe('fr:Enregistrer');
  });

  it('leaves the cache to a provider inside it, which reads its own translation there after its next ones lack it', async () => {
    function Label() {
      const t = useGT();
      return <i>{t`Save`}</i>;
    }
    const tree = (inner: Record<string, Catalog>) => (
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

    expect(shown()).toBe('de:SpeichernSichern');
  });

  it('keeps a translation a provider inside another was given, when its next translations lack it', async () => {
    function Label() {
      const t = useGT();
      return <i>{t`Save`}</i>;
    }
    const tree = (inner: Record<string, Catalog>) => (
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

  it('ends on the locale chosen last when two loads finish out of order', async () => {
    await render();
    act(() => setLocale('fr'));
    await loading('fr');
    act(() => setLocale('es'));
    await loading('es');

    await finish('es');
    await finish('fr');

    expect(shown()).toBe('es:Guardar');
    expect(savedLocale()).toBe('es');
  });

  it('changes nothing through a setter kept from before its prop was given', async () => {
    await render();
    const earlierSetLocale = setLocale;
    await render({ locale: 'de' });

    await act(async () => earlierSetLocale('fr'));
    expect(loadTranslations).not.toHaveBeenCalledWith('fr');
    expect(shown()).toBe('de:Speichern');
    expect(savedLocale()).toBe('de');

    await render();
    expect(shown()).toBe('de:Speichern');
  });

  it('changes nothing through a setter that a child calls as its prop is given', async () => {
    function ChoosesFrenchOnMount() {
      const setLocaleOnMount = useSetLocale();
      useEffect(() => setLocaleOnMount('fr'), [setLocaleOnMount]);
      return null;
    }
    await render();

    await act(async () => {
      root.render(
        <GTProvider locale='de' fallback={<Fallback />}>
          <Probe />
          <ChoosesFrenchOnMount />
        </GTProvider>
      );
    });
    expect(loadTranslations).not.toHaveBeenCalledWith('fr');
    await render();

    expect(shown()).toBe('de:Speichern');
    expect(savedLocale()).toBe('de');
  });

  it('follows a locale prop, and saves nothing when its setter is called', async () => {
    await render({ locale: 'fr' });
    expect(shown()).toBe('fr:Loading');
    await finish('fr');
    expect(shown()).toBe('fr:Enregistrer');

    await act(async () => setLocale('es'));
    expect(shown()).toBe('fr:Enregistrer');
    expect(savedLocale()).toBe('de');

    await render({ locale: 'de' });
    expect(shown()).toBe('de:Speichern');
  });

  it.each([{}, { locale: 'de-AT' }])(
    'matches the locale it renders only when that locale changes, given %o',
    async (props) => {
      await render(props);
      const resolveSupportedLocale = vi.spyOn(
        getI18nConfig(),
        'resolveSupportedLocale'
      );

      await render(props);
      await render(props);

      expect(shown()).toBe('de:Speichern');
      expect(resolveSupportedLocale).not.toHaveBeenCalled();
    }
  );

  it('does not match its locale prop again when the store changes', async () => {
    await render({ locale: 'de-AT' });
    const resolveSupportedLocale = vi.spyOn(
      getI18nConfig(),
      'resolveSupportedLocale'
    );

    const changed = changeLocale('es');
    await loading('es');
    await finish('es');
    await act(async () => changed);

    expect(shown()).toBe('de:Speichern');
    expect(resolveSupportedLocale).not.toHaveBeenCalledWith('de-AT');
  });

  it('loads the configured locale of a server-rendered provider outside it, which keeps its own', async () => {
    function OuterLocale() {
      return <b>{useLocale()} </b>;
    }
    await act(async () => {
      root.render(
        <GTProvider locale='fr-CA' translations={{ 'fr-CA': {} }}>
          <OuterLocale />
          <GTProvider fallback={<Fallback />}>
            <Probe />
          </GTProvider>
        </GTProvider>
      );
    });
    await loading('fr');
    await finish('fr');

    expect(shown()).toBe('fr-CA fr:Enregistrer');
    expect(getLocale()).toBe('fr-CA');
  });

  it.each([
    { defaultLocale: 'grc', locales: ['en'] },
    { defaultLocale: 'en', locales: ['grc', 'el'] },
  ] as const)(
    'switches between greetings with $defaultLocale as the source',
    async ({ defaultLocale, locales }) => {
      const greetings = {
        grc: 'Χαῖρε, ὦ ξένε.',
        en: 'Hello, stranger.',
        el: 'Γεια σου, ξένε.',
      };
      const source = greetings[defaultLocale];
      const hash = hashSource({ source, dataFormat: 'JSX' });
      const translations = Object.fromEntries(
        locales.map((locale) => [locale, { [hash]: greetings[locale] }])
      );
      document.cookie = `generaltranslation.locale=${defaultLocale};path=/`;
      initializeGTSRAClient({
        defaultLocale,
        locales: [...locales],
        loadTranslations: async (locale) => translations[locale],
      });
      await act(async () => {
        root.render(
          <GTProvider>
            <LocaleSelector />
            <output>
              <T>{source}</T>
            </output>
          </GTProvider>
        );
      });

      const selector = container.querySelector('select')!;
      const greeting = () => container.querySelector('output')?.textContent;
      expect(selector.querySelector('option[value="grc"]')?.textContent).toBe(
        'Ancient Greek'
      );
      expect(selector.value).toBe(defaultLocale);
      expect(greeting()).toBe(source);
      for (const locale of locales) {
        await act(async () => {
          selector.value = locale;
          selector.dispatchEvent(new Event('change', { bubbles: true }));
        });
        expect(getLocale()).toBe(locale);
        expect(greeting()).toBe(greetings[locale]);
      }
    }
  );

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

    expect(shown()).toBe('toString:Speichern');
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

      await act(async () => setLocale('de'));
      expect(savedLocale()).toBe('de');
      await act(async () => setLocale('en'));
      expect(savedLocale()).toBe('en');

      expect(commits).toEqual(['undefined>de:Speichern', 'undefined>en:Save']);
    });

    it('shows the translations of a locale whose load failed in the commit that chooses it again, once they were loaded outside the provider', async () => {
      loadTranslations.mockRejectedValueOnce(new Error('offline'));
      await render();
      expect(shown()).toBe('de:Save');
      await getTranslationsSnapshot('de');

      act(() => setLocale('de'));

      expect(shown()).toBe('de:Speichern');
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
        flushSync(() =>
          root.render(
            <GTProvider fallback={<Fallback />}>
              <Probe />
            </GTProvider>
          )
        );
        between = `${shown()}|${savedLocale()}`;
      });

      expect(between).toBe('de:Speichern|de');
      expect(shown()).toBe('de:Speichern');
    });

    it('shows a locale loaded outside the provider once hydration is over, without loading it', async () => {
      document.cookie = 'generaltranslation.locale=fr;path=/';
      setUp();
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

      expect(shown()).toBe('fr:Enregistrer');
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
    expect(shown()).toBe('de:Speichern');
  });

  it('renders translations it is given at once, without loading any', async () => {
    await act(async () => {
      root.render(
        <GTProvider locale='fr' translations={{ fr: catalogs.fr }}>
          <Probe />
        </GTProvider>
      );
    });

    expect(shown()).toBe('fr:Enregistrer');
    expect(loadTranslations).not.toHaveBeenCalled();
  });
  describe('outside components', () => {
    it('gives getGT() and getMessages() the locale of the store the provider follows, once it has loaded', async () => {
      await render();
      expect((await getGT())`Save`).toBe('Speichern');

      act(() => setLocale('fr'));
      await loading('fr');
      expect((await getMessages())('Save')).toBe('Speichern');
      await finish('fr');

      expect(shown()).toBe('fr:Enregistrer');
      expect((await getGT())`Save`).toBe('Enregistrer');
      expect((await getMessages())('Save')).toBe('Enregistrer');
    });

    it('tells onLocaleChange() listeners of each change, which getGT() and getMessages() then render', async () => {
      const heard: string[] = [];
      const stop = onLocaleChange(async (locale) => {
        const [t, m] = await Promise.all([getGT(), getMessages()]);
        heard.push(`${locale}:${t`Save`}:${m('Save')}`);
      });
      expect(getLocale()).toBe('de');
      await changeLocale(getLocale());
      await changeLocale(getLocale());
      await render();

      act(() => setLocale('fr'));
      await loading('fr');
      expect(`${getLocale()}:${(await getMessages())('Save')}`).toBe(
        'de:Speichern'
      );
      await finish('fr');
      stop();

      expect(shown()).toBe('fr:Enregistrer');
      expect(heard).toEqual([
        'de:Speichern:Speichern',
        'fr:Enregistrer:Enregistrer',
      ]);
    });

    it('tells onLocaleChange() listeners once the first locale has loaded, which is no change of locale', async () => {
      const heard: string[] = [];
      const stop = onLocaleChange(async (locale) =>
        heard.push(`${locale}:${(await getMessages())('Save')}`)
      );

      await render();
      stop();

      expect(shown()).toBe('de:Speichern');
      expect(heard).toEqual(['de:Speichern']);
    });

    it('tells the listeners once when a getter loads the first locale, whatever a provider is told to render', async () => {
      const heard: string[] = [];
      const stop = onLocaleChange(async (locale) =>
        heard.push(`${locale}:${(await getMessages())('Save')}`)
      );
      await render({ locale: 'en' });
      expect(heard).toEqual([]);

      expect((await getMessages())('Save')).toBe('Speichern');
      expect(heard).toEqual(['de:Speichern']);
      expect(shown()).toBe('en:Save');

      await render();
      await changeLocale(getLocale());
      stop();

      expect(shown()).toBe('de:Speichern');
      expect(heard).toEqual(['de:Speichern']);
    });

    it('shows the first locale once a getter loads what failed to load in the provider', async () => {
      loadTranslations.mockRejectedValueOnce(new Error('offline'));
      await render();
      expect(shown()).toBe('de:Save');

      await act(async () => {
        await getMessages();
      });

      expect(shown()).toBe('de:Speichern');
    });

    it('shows the first locale once a setLocale() outside components loads what failed to load in the provider', async () => {
      loadTranslations.mockRejectedValueOnce(new Error('offline'));
      await render();
      expect(shown()).toBe('de:Save');

      await act(async () => changeLocale(getLocale()));

      expect(shown()).toBe('de:Speichern');
      expect((await getMessages())('Save')).toBe('Speichern');
    });

    it('follows a setLocale() made outside components, and leaves the store alone under a locale prop', async () => {
      await render();

      const changed = changeLocale('es');
      await loading('es');
      await finish('es');
      await act(async () => changed);
      expect(shown()).toBe('es:Guardar');
      expect(savedLocale()).toBe('es');

      await render({ locale: 'de' });
      expect(shown()).toBe('de:Speichern');
      expect(`${getLocale()}:${(await getGT())`Save`}`).toBe('es:Guardar');
    });

    it('follows the store of the setup again once it is no longer given translations', async () => {
      await act(async () => {
        root.render(
          <GTProvider locale='fr' translations={{ fr: catalogs.fr }}>
            <Probe />
          </GTProvider>
        );
      });
      expect(getLocale()).toBe('fr');
      const heard: string[] = [];
      const stop = onLocaleChange(() => heard.push(getLocale()));

      await render();
      stop();
      expect(shown()).toBe('de:Speichern');
      // Once for the store that is back, and once when its first translations are in.
      expect(heard).toEqual(['de', 'de']);

      const changed = changeLocale('es');
      await loading('es');
      await finish('es');
      await act(async () => changed);
      expect(shown()).toBe('es:Guardar');
    });

    it('leaves the browser condition store for the browser to create', async () => {
      await render();

      const conditionStore = createOrUpdateBrowserConditionStore({});

      expect(conditionStore.getLocale()).toBe('de');
    });
  });
});

describe('GTSegment', () => {
  const helloKey = hashSource({ source: 'Hello', dataFormat: 'MESSAGE_TREE' });
  const de = { [key]: 'Speichern', [helloKey]: 'Hallo' };
  let root: Root | undefined;
  let container: HTMLDivElement;
  const shown = () =>
    Array.from(container.querySelectorAll('output'), (o) => o.textContent);

  function SaveAndHello() {
    const t = useGT();
    return <output>{`${t`Save`}|${t`Hello`}`}</output>;
  }

  function initialize() {
    Reflect.deleteProperty(
      Reflect.get(globalThis, '__generaltranslation'),
      'i18n'
    );
    initializeGTSRAClient({
      defaultLocale: 'en',
      locales: ['en', 'de', 'fr'],
      loadTranslations: async () => de,
    });
  }

  const render = (node: ReactNode) =>
    act(async () => {
      root ??= createRoot(container);
      root.render(node);
    });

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
    await render(
      <GTProvider locale='de' translations={{ de: { [key]: 'Speichern' } }}>
        <SaveAndHello />
        <GTSegment locale='de' translations={{ [helloKey]: 'Hallo' }}>
          <SaveAndHello />
          <GTSegment locale='de' translations={{ [key]: 'Sichern' }}>
            <SaveAndHello />
          </GTSegment>
          <GTSegment locale='fr' translations={{ [key]: 'Enregistrer' }}>
            <SaveAndHello />
          </GTSegment>
        </GTSegment>
      </GTProvider>
    );

    expect(shown()).toEqual([
      'Speichern|Hello',
      'Speichern|Hallo',
      'Sichern|Hallo',
      'Speichern|Hallo',
    ]);
  });

  it('renders on the server only what its provider and segments hold, so the browser hydrates it', async () => {
    const tree = (Provider: typeof GTProvider) => (
      <Provider locale='de' translations={{ de: {} }}>
        <GTSegment locale='de' translations={{ [key]: 'Speichern' }}>
          <SaveAndHello />
        </GTSegment>
      </Provider>
    );
    // A server's cache holds the whole locale once a server component has loaded it.
    await getReactI18nCache().loadTranslations('de');
    container.innerHTML = renderToString(tree(ServerGTProvider));
    expect(shown()).toEqual(['Speichern|Hello']);

    initialize();
    const onRecoverableError = vi.fn();
    await act(async () => {
      root = hydrateRoot(container, tree(GTProvider), { onRecoverableError });
    });

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(shown()).toEqual(['Speichern|Hello']);
  });

  it('keeps its translations to its children, so a part mounted later outside it renders what the server did', async () => {
    const tree = (later: boolean) => (
      <GTProvider locale='de' translations={{ de: {} }}>
        <GTSegment locale='de' translations={{ [key]: 'Speichern' }}>
          <SaveAndHello />
        </GTSegment>
        {later && <SaveAndHello />}
      </GTProvider>
    );
    await render(tree(false));
    await render(tree(true));

    expect(shown()).toEqual(['Speichern|Hello', 'Save|Hello']);
  });

  it('throws when rendered outside a GTProvider', () => {
    expect(() =>
      renderToString(<GTSegment locale='de' translations={{}} />)
    ).toThrow('outside of a <GTProvider>');
  });
});
