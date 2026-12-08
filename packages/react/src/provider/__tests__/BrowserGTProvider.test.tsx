// @vitest-environment jsdom
import { act, StrictMode, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getReadonlyConditionStore,
  initializeI18nConfig,
} from '@generaltranslation/react-core/pure';
import {
  getLocale,
  getRegion,
  onLocaleChange,
  setLocale as changeLocale,
} from 'gt-i18n';
import {
  useEnableI18n,
  useLocale,
  useRegion,
  useSetEnableI18n,
  useSetLocale,
  useSetRegion,
} from '@generaltranslation/react-core/hooks';
import { getCookieValue } from '../../condition-store/cookies';
import { ReadonlyConditionStore } from 'gt-i18n/internal';
import {
  isReadonlyConditionStoreInitialized,
  setReadonlyConditionStore,
} from '../../condition-store/singleton-operations';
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

type ServerProps = { locale: string; region?: string; enableI18n: boolean };

let setLocale: ReturnType<typeof useSetLocale>;
let setRegion: ReturnType<typeof useSetRegion>;
let setEnableI18n: ReturnType<typeof useSetEnableI18n>;

function Probe() {
  const [count, setCount] = useState(0);
  setLocale = useSetLocale();
  setRegion = useSetRegion();
  setEnableI18n = useSetEnableI18n();
  return (
    <>
      <output>{`${useLocale()}:${useRegion()}:${useEnableI18n()}`}</output>
      <button onClick={() => setCount(count + 1)}>{count}</button>
    </>
  );
}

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
      document.cookie = `${cookie.split('=')[0].trim()}=;max-age=0;path=/`;
    }
    resetI18n();
    vi.unstubAllGlobals();
  });

  async function render(props: ServerProps) {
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
    expect(isReadonlyConditionStoreInitialized()).toBe(false);

    await renderWithSync('fr', true);
    expect(cookie('locale')).toBe('fr');
    expect(getLocale()).toBe('fr');
  });

  it('gives code outside components the conditions the server rendered, whatever the cookies say', async () => {
    document.cookie = 'generaltranslation.locale=es;path=/';
    const listener = vi.fn();
    const stop = onLocaleChange(listener);

    await render({ locale: 'de', region: 'CA', enableI18n: true });
    expect(`${getLocale()}:${getRegion()}`).toBe('de:CA');

    await changeLocale('de');
    expect(reload).not.toHaveBeenCalled();

    // Outside components a change asks the server for the page again, as useSetLocale() does: nothing loads and nothing changes here.
    await changeLocale('fr');
    stop();
    expect(cookie('locale')).toBe('fr');
    expect(reload).toHaveBeenCalledExactlyOnceWith({
      locale: 'fr',
      region: 'CA',
      enableI18n: true,
    });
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

  it('keeps the server locale while pending and after rejection, preserving client state', async () => {
    const snapshot = { locale: 'en', enableI18n: true };
    await render(snapshot);
    await act(async () => setLocale('fr'));
    expect(cookie('locale')).toBe('fr');
    expect(cookie('locale-reset')).toBe('true');
    await act(async () => container.querySelector('button')!.click());
    expect(conditions()).toBe('en:undefined:true');

    await render(snapshot);
    expect(cookie('locale')).toBe('en');
    expect(conditions()).toBe('en:undefined:true');

    await render({ ...snapshot });
    expect(conditions()).toBe('en:undefined:true');
    expect(cookie('locale')).toBe('en');
    expect(container.querySelector('button')!.textContent).toBe('1');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledWith({
      locale: 'fr',
      region: undefined,
      enableI18n: true,
    });
  });

  it('renders an accepted locale from the new server snapshot, and tells the listeners once', async () => {
    const heard: string[] = [];
    const stop = onLocaleChange(() =>
      heard.push(`${getLocale()}:${conditions()}`)
    );
    await render({ locale: 'en', enableI18n: true });
    await act(async () => setLocale('fr'));
    expect(conditions()).toBe('en:undefined:true');
    expect(heard).toEqual([]);

    await render({ locale: 'fr', enableI18n: true });
    await render({ locale: 'fr', enableI18n: true });
    stop();
    expect(conditions()).toBe('fr:undefined:true');
    expect(heard).toEqual(['fr:fr:undefined:true']);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('gives the store back to the setup when it unmounts, and tells the listeners of each handover', async () => {
    const fromSetup = new ReadonlyConditionStore({ locale: 'es' });
    setReadonlyConditionStore(fromSetup);
    const heard: string[] = [];
    const stop = onLocaleChange(() => heard.push(getLocale()));

    await render({ locale: 'de', enableI18n: true });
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
    expect(getReadonlyConditionStore()).toBe(fromSetup);
    expect(heard).toEqual(['de', 'fr', 'es']);
  });

  it('tells the listeners of a provider that takes over from a later setup, though an earlier setup also changed elsewhere', async () => {
    // As the store of an app that reloads to change locale.
    setReadonlyConditionStore(
      Object.assign(new ReadonlyConditionStore({ locale: 'en' }), {
        changesExternally: true,
      })
    );
    await render({ locale: 'de', enableI18n: true });
    await act(async () => root.render(null));

    setReadonlyConditionStore(new ReadonlyConditionStore({ locale: 'fr' }));
    const heard: string[] = [];
    const stop = onLocaleChange(() => heard.push(getLocale()));
    await render({ locale: 'en', enableI18n: true });
    stop();

    expect(heard).toEqual(['en']);
  });

  it('tells the listeners once for each change under StrictMode, which runs every effect twice', async () => {
    setReadonlyConditionStore(new ReadonlyConditionStore({ locale: 'es' }));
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
    await render({ locale: 'en-GB', enableI18n: true });

    await changeLocale(getLocale());
    // A list of preferences is the same request when the locale on the page is the one that wins.
    await changeLocale(['en-GB']);
    await changeLocale(['en-GB', 'en-US']);

    expect(getLocale()).toBe('en-GB');
    expect(cookie('locale')).toBe('en-GB');
    expect(reload).not.toHaveBeenCalled();

    await changeLocale(['en-US', 'en-GB']);
    expect(reload).toHaveBeenCalledExactlyOnceWith({
      locale: 'en-us',
      region: undefined,
      enableI18n: true,
    });
  });

  it('reads a page in a locale the config lacks as the locale it falls back to', async () => {
    await render({ locale: 'fr-CA', enableI18n: true });

    await changeLocale(getLocale());
    await changeLocale('fr');
    await changeLocale(['fr-CA', 'fr']);
    expect(cookie('locale')).toBe('fr-CA');
    expect(reload).not.toHaveBeenCalled();

    await changeLocale('de');
    expect(reload).toHaveBeenCalledExactlyOnceWith({
      locale: 'de',
      region: undefined,
      enableI18n: true,
    });
  });

  it('asks for no reload when the page has the locale that wins a list, after one the config lacks', async () => {
    await render({ locale: 'en-US', enableI18n: true });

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
    await render({ locale: 'brand', enableI18n: true });

    await changeLocale('brand');
    expect(reload).not.toHaveBeenCalled();

    await changeLocale('partner');
    expect(cookie('locale')).toBe('partner');
    expect(reload).toHaveBeenCalledExactlyOnceWith({
      locale: 'partner',
      region: undefined,
      enableI18n: true,
    });
  });

  it('prefers server props over cookies and requests a reload for region and enableI18n changes', async () => {
    document.cookie = 'generaltranslation.locale=es;path=/';
    document.cookie = 'generaltranslation.region=US;path=/';
    document.cookie = 'generaltranslation.enable-i18n=false;path=/';

    await render({ locale: 'de', region: 'CA', enableI18n: true });
    expect(conditions()).toBe('de:CA:true');
    expect(cookie('locale')).toBe('de');
    expect(cookie('region')).toBe('CA');
    expect(cookie('enable-i18n')).toBe('true');

    await act(async () => setRegion('MX'));
    expect(conditions()).toBe('de:CA:true');
    expect(cookie('region')).toBe('MX');
    expect(reload).toHaveBeenLastCalledWith({
      locale: 'de',
      region: 'MX',
      enableI18n: true,
    });

    await act(async () => setEnableI18n(false));
    expect(conditions()).toBe('de:CA:true');
    expect(cookie('enable-i18n')).toBe('false');
    expect(reload).toHaveBeenLastCalledWith({
      locale: 'de',
      region: 'CA',
      enableI18n: false,
    });

    const listener = vi.fn();
    const stop = onLocaleChange(listener);
    await render({ locale: 'de', region: 'MX', enableI18n: false });
    stop();
    expect(conditions()).toBe('de:MX:false');
    expect(listener).toHaveBeenCalledExactlyOnceWith('de');
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
