// @vitest-environment jsdom
import { act, StrictMode, useEffect, useLayoutEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getConditionStore,
  getI18nConfig,
  getGlobalTranslationsSnapshot,
  getTranslationsSnapshot,
  initializeI18nConfig,
  isConditionStoreInitialized,
  setConditionStore,
  updateGlobalTranslationsSnapshot,
} from '@generaltranslation/react-core/pure';
import { getLocale, onLocaleChange, setLocale as changeLocale } from 'gt-i18n';
import { useLocale, useSetLocale } from '@generaltranslation/react-core/hooks';
import { initializeGTSRAClient } from '../../setup/initializeGTSRAClient';
import { getCookieValue } from '../../condition-store/cookies';
import { BrowserGTProvider } from '../BrowserGTProvider';

// Keep the real provider/context, isolating only translation-cache work.
vi.mock('@generaltranslation/react-core/pure', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@generaltranslation/react-core/pure')
  >()),
  I18nStore: class {
    updateTranslations() {}
  },
}));

type ServerProps = { locale: string };

let setLocale: ReturnType<typeof useSetLocale>;

function Probe() {
  const [count, setCount] = useState(0);
  setLocale = useSetLocale();
  return (
    <>
      <output>{useLocale()}</output>
      <button onClick={() => setCount(count + 1)}>{count}</button>
    </>
  );
}

// The store of a setup, with one locale.
const fixedStore = (locale: string) => ({
  getLocale: () => locale,
  setLocale: () => {},
});

function resetI18n() {
  const registry = Reflect.get(globalThis, '__generaltranslation');
  // Keep the React context captured by InternalGTProvider at import time.
  if (registry) Reflect.deleteProperty(registry, 'i18n');
}

describe('BrowserGTProvider server-provided conditions', () => {
  let root: Root;
  let container: HTMLDivElement;
  const reload = vi.fn();
  const conditions = () => container.querySelector('output')!.textContent;
  const cookie = (name: string) =>
    getCookieValue({ cookieName: `generaltranslation.${name}` });

  beforeEach(() => {
    resetI18n();
    initializeI18nConfig({
      defaultLocale: 'en',
      locales: ['en', 'fr', 'es', 'de'],
    });
    container = document.createElement('div');
    root = createRoot(container);
    reload.mockClear();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    for (const cookie of document.cookie.split(';')) {
      const [cookieName = ''] = cookie.split('=');
      document.cookie = `${cookieName.trim()}=;max-age=0;path=/`;
    }
    resetI18n();
    vi.unstubAllGlobals();
  });

  async function render(props: ServerProps & { _cookiesEnabled?: boolean }) {
    await act(async () => {
      root.render(
        <BrowserGTProvider {...props} _reload={reload} translations={{}}>
          <Probe />
        </BrowserGTProvider>
      );
    });
  }

  it('leaves the conditions cookies alone until it may sync them', async () => {
    const renderWithSync = (locale: string, syncConditions: boolean) =>
      act(async () => {
        root.render(
          <BrowserGTProvider
            locale={locale}
            translations={{}}
            _syncConditions={syncConditions}
          />
        );
      });

    // A prerendered shell's build-time locale is not the visitor's choice.
    await renderWithSync('en', false);
    expect(document.cookie).toBe('');
    expect(isConditionStoreInitialized()).toBe(false);

    await renderWithSync('fr', true);
    expect(cookie('locale')).toBe('fr');
    expect(getLocale()).toBe('fr');
  });

  it('gives code outside components the conditions the server rendered, whatever the cookies say', async () => {
    document.cookie = 'generaltranslation.locale=es;path=/';
    const listener = vi.fn();
    const stop = onLocaleChange(listener);

    await render({ locale: 'de' });
    expect(getLocale()).toBe('de');

    await changeLocale('de');
    expect(reload).not.toHaveBeenCalled();

    // Outside components a change asks the server for the page again, as useSetLocale() does: nothing loads and nothing changes here.
    await changeLocale('fr');
    stop();
    expect(cookie('locale')).toBe('fr');
    expect(reload).toHaveBeenCalledExactlyOnceWith({ locale: 'fr' });
    expect(getLocale()).toBe('de');
    expect(listener).not.toHaveBeenCalled();

    // A provider inside it renders another locale for its components only.
    await act(async () => {
      root.render(
        <BrowserGTProvider locale='de' translations={{}} _reload={reload}>
          <BrowserGTProvider locale='fr' translations={{}} />
        </BrowserGTProvider>
      );
    });
    expect(getLocale()).toBe('de');
  });

  it('matches a change asked for outside components once', async () => {
    await render({ locale: 'de' });
    const resolveSupportedLocale = vi.spyOn(
      getI18nConfig(),
      'resolveSupportedLocale'
    );

    await changeLocale('fr-FR');

    expect(cookie('locale')).toBe('fr');
    expect(reload).toHaveBeenCalledExactlyOnceWith({ locale: 'fr' });
    expect(resolveSupportedLocale.mock.calls).toEqual([['fr-FR'], ['de']]);
    resolveSupportedLocale.mockRestore();
  });

  it('matches a change asked for from a component before it saves it', async () => {
    await render({ locale: 'de' });

    await act(async () => setLocale('fr-FR'));

    expect(cookie('locale')).toBe('fr');
    expect(reload).toHaveBeenCalledExactlyOnceWith({ locale: 'fr' });
  });

  it.each([false, true])(
    'honors a layout effect selection as cookies change to %s',
    async (enabled) => {
      function Switch({ ready }: { ready: boolean }) {
        const switchLocale = useSetLocale();
        useLayoutEffect(() => {
          if (ready) switchLocale('es');
        }, [ready, switchLocale]);
        return null;
      }
      const next = vi.fn();
      const show = (ready: boolean) =>
        act(async () =>
          root.render(
            <BrowserGTProvider
              locale='fr'
              translations={{}}
              _cookiesEnabled={ready ? enabled : !enabled}
              _reload={ready ? next : reload}
            >
              <Switch ready={ready} />
            </BrowserGTProvider>
          )
        );
      await show(false);
      const saved = document.cookie;
      await show(true);
      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({ locale: 'es' })
      );
      if (enabled) {
        expect(cookie('locale')).toBe('es');
        expect(cookie('locale-reset')).toBe('true');
      } else {
        expect(document.cookie).toBe(saved);
      }
    }
  );

  it('keeps retained setters working after unmount without a cookie policy', async () => {
    await render({ locale: 'fr' });
    const retained = setLocale;
    await act(async () => root.render(null));
    retained('es');
    expect(cookie('locale')).toBe('es');
    expect(reload).toHaveBeenCalledWith(
      expect.objectContaining({ locale: 'es' })
    );
  });

  it('keeps server state and requests locale changes without modifying cookies while disabled', async () => {
    const snapshot = { locale: 'fr', _cookiesEnabled: false };
    await render(snapshot);
    await act(async () => setLocale('es'));

    expect(conditions()).toBe('fr');
    expect(reload).toHaveBeenCalledWith(
      expect.objectContaining({ locale: 'es' })
    );
    expect(document.cookie).toBe('');
    await render({ ...snapshot, _cookiesEnabled: true });
    expect(cookie('locale')).toBe('fr');

    const saved = document.cookie;
    const previousSetter = setLocale;
    await render({ ...snapshot, locale: 'de' });
    await act(async () => previousSetter('en'));
    expect(reload).toHaveBeenLastCalledWith(
      expect.objectContaining({ locale: 'en' })
    );
    await act(async () => setLocale('es'));
    expect(document.cookie).toBe(saved);
  });

  it('keeps the server locale while pending and after rejection, preserving client state', async () => {
    const snapshot = { locale: 'en' };
    await render(snapshot);
    await act(async () => setLocale('fr'));
    expect(cookie('locale')).toBe('fr');
    expect(cookie('locale-reset')).toBe('true');
    await act(async () => container.querySelector('button')!.click());
    expect(conditions()).toBe('en');

    await render(snapshot);
    expect(cookie('locale')).toBe('en');
    expect(conditions()).toBe('en');

    await render({ ...snapshot });
    expect(conditions()).toBe('en');
    expect(cookie('locale')).toBe('en');
    expect(container.querySelector('button')!.textContent).toBe('1');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledWith({ locale: 'fr' });
  });

  it('renders an accepted locale from the new server snapshot, and tells the listeners once', async () => {
    const heard: string[] = [];
    const stop = onLocaleChange(() =>
      heard.push(`${getLocale()}:${conditions()}`)
    );
    await render({ locale: 'en' });
    await act(async () => setLocale('fr'));
    expect(conditions()).toBe('en');
    expect(heard).toEqual([]);

    await render({ locale: 'fr' });
    await render({ locale: 'fr' });
    stop();
    expect(conditions()).toBe('fr');
    expect(heard).toEqual(['fr:fr']);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('gives the store back to the setup when it unmounts, and tells the listeners of each handover', async () => {
    const fromSetup = fixedStore('es');
    setConditionStore(fromSetup);
    const heard: string[] = [];
    const stop = onLocaleChange(() => heard.push(getLocale()));

    await render({ locale: 'de' });
    expect(heard).toEqual(['de']);

    // Another provider in its place, as a route with its own provider is.
    await act(async () => {
      root.render(
        <BrowserGTProvider key='next' locale='fr' translations={{}}>
          <Probe />
        </BrowserGTProvider>
      );
    });
    expect(heard).toEqual(['de', 'fr']);

    await act(async () => root.render(null));
    stop();
    expect(getConditionStore()).toBe(fromSetup);
    expect(heard).toEqual(['de', 'fr', 'es']);
  });

  it('tells the listeners of a provider that takes over from a later setup, though an earlier setup also changed elsewhere', async () => {
    // As the store of an app that reloads to change locale.
    setConditionStore({ ...fixedStore('en'), changesExternally: true });
    await render({ locale: 'de' });
    await act(async () => root.render(null));

    setConditionStore(fixedStore('fr'));
    const heard: string[] = [];
    const stop = onLocaleChange(() => heard.push(getLocale()));
    await render({ locale: 'en' });
    stop();

    expect(heard).toEqual(['en']);
  });

  it('tells the listeners once for each change under StrictMode, which runs every effect twice', async () => {
    setConditionStore(fixedStore('es'));
    const heard: string[] = [];
    const stop = onLocaleChange(() => heard.push(getLocale()));
    const renderStrict = (locale: string) =>
      act(async () => {
        root.render(
          <StrictMode>
            <BrowserGTProvider locale={locale} translations={{}} />
          </StrictMode>
        );
      });

    await renderStrict('de');
    await renderStrict('fr');
    stop();

    expect(heard).toEqual(['de', 'fr']);
  });

  it('asks for no reload of the locale on the page, however the server spelled it', async () => {
    resetI18n();
    initializeI18nConfig({
      defaultLocale: 'en-us',
      locales: ['en-us', 'en-gb'],
      customMapping: { 'en-us': { code: 'en-US' }, 'en-gb': { code: 'en-GB' } },
    });
    await render({ locale: 'en-GB' });

    await changeLocale(getLocale());
    // A list of preferences is the same request when the locale on the page is the one that wins.
    await changeLocale(['en-GB']);
    await changeLocale(['en-GB', 'en-US']);

    expect(getLocale()).toBe('en-GB');
    expect(cookie('locale')).toBe('en-GB');
    expect(reload).not.toHaveBeenCalled();

    await changeLocale(['en-US', 'en-GB']);
    expect(reload).toHaveBeenCalledExactlyOnceWith({ locale: 'en-us' });
  });

  it('reads a page in a locale the config lacks as the locale it falls back to', async () => {
    await render({ locale: 'fr-CA' });

    await changeLocale(getLocale());
    await changeLocale('fr');
    await changeLocale(['fr-CA', 'fr']);
    expect(cookie('locale')).toBe('fr-CA');
    expect(reload).not.toHaveBeenCalled();

    await changeLocale('de');
    expect(reload).toHaveBeenCalledExactlyOnceWith({ locale: 'de' });
  });

  it('asks for no reload when the page has the locale that wins a list, after one the config lacks', async () => {
    await render({ locale: 'en-US' });

    // ja matches nothing, and on its own would fall back to the default, en, as en-US does.
    await changeLocale(['ja', 'en-US']);

    expect(cookie('locale')).toBe('en-US');
    expect(reload).not.toHaveBeenCalled();
  });

  it('asks for a reload to change between two names the config gives one locale', async () => {
    resetI18n();
    initializeI18nConfig({
      defaultLocale: 'brand',
      locales: ['brand', 'partner'],
      customMapping: { brand: { code: 'en-GB' }, partner: { code: 'en-GB' } },
    });
    await render({ locale: 'brand' });

    await changeLocale('brand');
    expect(reload).not.toHaveBeenCalled();

    await changeLocale('partner');
    expect(cookie('locale')).toBe('partner');
    expect(reload).toHaveBeenCalledExactlyOnceWith({ locale: 'partner' });
  });

  it('prefers server props over cookies', async () => {
    document.cookie = 'generaltranslation.locale=es;path=/';

    await render({ locale: 'de' });
    expect(conditions()).toBe('de');
    expect(cookie('locale')).toBe('de');
  });
});

describe('BrowserGTProvider in production', () => {
  let root: Root;

  beforeEach(() => {
    resetI18n();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    initializeGTSRAClient({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      cacheUrl: null,
    });
    root = createRoot(document.createElement('div'));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    const registry = Reflect.get(globalThis, '__generaltranslation');
    Reflect.deleteProperty(registry.reactCore, 'translationsSnapshot');
    Reflect.deleteProperty(registry.reactCore, 'translationsSnapshotLoader');
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    resetI18n();
  });

  it("publishes the server's translations before child effects read them", async () => {
    const translations = { fr: { hash: 'Sauver' } };
    const read = vi.fn();
    function Reader() {
      useEffect(() => {
        read(getGlobalTranslationsSnapshot());
      }, []);
      return null;
    }

    await act(async () => {
      root.render(
        <BrowserGTProvider locale='fr' translations={translations}>
          <Reader />
        </BrowserGTProvider>
      );
    });

    expect(read).toHaveBeenCalledWith(translations);
    const snapshot = await getTranslationsSnapshot('fr');
    expect(snapshot).toEqual(translations);
    expect(snapshot.fr).not.toBe(translations.fr);
  });

  it("leaves out a prerendered shell's translations", async () => {
    updateGlobalTranslationsSnapshot({ fr: { hash: 'Enregistrer' } });

    await act(async () => {
      root.render(
        <BrowserGTProvider
          locale='fr'
          _syncConditions={false}
          translations={{ fr: { hash: 'Sauver' } }}
        />
      );
    });

    await expect(getTranslationsSnapshot('fr')).resolves.toEqual({
      fr: { hash: 'Enregistrer' },
    });
  });
});
