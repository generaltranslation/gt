// @vitest-environment jsdom
import { act, useState } from 'react';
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

  it('gives the store back to the setup when it unmounts', async () => {
    const fromSetup = new ReadonlyConditionStore({ locale: 'es' });
    setReadonlyConditionStore(fromSetup);

    await render({ locale: 'de', enableI18n: true });
    expect(getLocale()).toBe('de');

    await act(async () => root.render(null));
    expect(getReadonlyConditionStore()).toBe(fromSetup);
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
