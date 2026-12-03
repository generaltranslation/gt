// @vitest-environment jsdom
import { StrictMode, act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { T } from '@generaltranslation/react-core/components';
import {
  useEnableI18n,
  useGT,
  useLocale,
  useRegion,
  useSetEnableI18n,
  useSetLocale,
  useSetRegion,
} from '@generaltranslation/react-core/hooks';
import { t } from 'gt-i18n';
import {
  ReactI18nCache,
  initializeI18nConfig,
  setReactI18nCache,
  type LiveSwitchRuntime,
} from '@generaltranslation/react-core/pure';
import { BrowserConditionStore } from '../../condition-store/BrowserConditionStore';
import { initializeGTSPA } from '../../setup/initializeGTSPA';
import { BrowserGTProvider } from '../BrowserGTProvider';
import { GTProvider } from '../GTProvider.client';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type LiveWindow = typeof window & { __gtLive?: LiveSwitchRuntime };

function createMockLiveSwitch(initialLocale = 'en') {
  let activeLocale = initialLocale;
  let version = 0;
  const listeners = new Set<() => void>();
  const notify = () => {
    version++;
    listeners.forEach((fn) => fn());
  };
  const s = vi.fn(async (locale: string) => {
    if (locale === activeLocale) return;
    activeLocale = locale;
    notify();
  });
  const e = vi.fn(async (enabled: boolean) => {
    if (!enabled) activeLocale = 'en';
    notify();
  });
  const r = vi.fn(async (state: { locale: string; enableI18n: boolean }) => {
    activeLocale = state.enableI18n ? state.locale : 'en';
    notify();
  });
  const runtime: LiveSwitchRuntime = {
    s,
    e,
    r,
    u: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    v: () => version,
    l: () => activeLocale,
    c: () => activeLocale,
  };
  return { runtime, s, e, r };
}

let container: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  delete (window as LiveWindow).__gtLive;
  document.cookie =
    'generaltranslation.locale=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  document.cookie =
    'generaltranslation.region=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  document.cookie =
    'generaltranslation.enable-i18n=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  initializeI18nConfig({ defaultLocale: 'en', locales: ['en', 'fr', 'es'] });
  setReactI18nCache(new ReactI18nCache({ loadTranslations: async () => ({}) }));
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(async () => {
  if (root) {
    await act(async () => {
      root!.unmount();
    });
    root = null;
  }
  delete (window as LiveWindow).__gtLive;
  container.remove();
});

describe('liveSwitch integration', () => {
  it('routes BrowserConditionStore and BrowserGTProvider updates through __gtLive.r without reloading', async () => {
    const live = createMockLiveSwitch('en');
    (window as LiveWindow).__gtLive = live.runtime;

    const store = new BrowserConditionStore({ locale: 'en', enableI18n: true });
    store.setLocale('fr');
    expect(live.r).toHaveBeenCalledWith({
      locale: 'fr',
      region: undefined,
      enableI18n: true,
    });

    let setLocale!: (locale: string) => void;
    let setEnableI18n!: (enabled: boolean) => void;
    function Probe() {
      setLocale = useSetLocale();
      setEnableI18n = useSetEnableI18n();
      return <output>{`${useLocale()}:${useEnableI18n()}`}</output>;
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(
        <BrowserGTProvider locale='en' translations={{}}>
          <Probe />
        </BrowserGTProvider>
      );
    });
    expect(container.textContent).toBe('en:true');

    await act(async () => {
      setLocale('fr');
    });
    expect(container.textContent).toBe('fr:true');

    await act(async () => {
      setEnableI18n(false);
    });
    expect(container.textContent).toBe('fr:false');
    expect(live.r).toHaveBeenLastCalledWith({
      locale: 'fr',
      region: undefined,
      enableI18n: false,
    });
  });

  it('drops stale async live switches in BrowserGTProvider when a newer switch wins', async () => {
    const resolvers: Array<() => void> = [];
    const r = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvers.push(resolve);
        })
    );
    (window as LiveWindow).__gtLive = { r };

    let setLocale!: (locale: string) => void;
    function Probe() {
      setLocale = useSetLocale();
      return <output>{useLocale()}</output>;
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(
        <BrowserGTProvider locale='en' translations={{}}>
          <Probe />
        </BrowserGTProvider>
      );
    });

    await act(async () => {
      setLocale('fr');
      setLocale('es');
    });
    expect(resolvers).toHaveLength(2);

    await act(async () => {
      resolvers[0]();
    });
    expect(container.textContent).toBe('en');

    await act(async () => {
      resolvers[1]();
    });
    expect(container.textContent).toBe('es');
  });

  it('preserves one-commit first render in SelfLoadingGTProvider when live.c() matches targetLocale', async () => {
    const live = createMockLiveSwitch('en');
    (window as LiveWindow).__gtLive = live.runtime;

    const commits: string[] = [];
    function Probe() {
      const loc = useLocale();
      commits.push(loc);
      return <output>{loc}</output>;
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(
        <GTProvider locale='en' fallback={<span>loading</span>}>
          <Probe />
        </GTProvider>
      );
    });
    expect(container.textContent).toBe('en');
    expect(commits).toEqual(['en']);
  });

  it('syncs solo outermost SelfLoadingGTProvider under StrictMode and isolates sibling root providers', async () => {
    const live = createMockLiveSwitch('en');
    (window as LiveWindow).__gtLive = live.runtime;

    function ReadLocale({ id }: { id: string }) {
      return <output data-testid={id}>{useLocale()}</output>;
    }

    let setShowSecond!: (show: boolean) => void;
    function App() {
      const [showSecond, _setShowSecond] = useState(true);
      setShowSecond = _setShowSecond;
      return (
        <>
          <GTProvider locale='fr'>
            <ReadLocale id='a' />
          </GTProvider>
          {showSecond && (
            <GTProvider locale='es'>
              <ReadLocale id='b' />
            </GTProvider>
          )}
        </>
      );
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(
        <StrictMode>
          <App />
        </StrictMode>
      );
    });
    expect(live.r).not.toHaveBeenCalled();

    await act(async () => {
      setShowSecond(false);
    });
    expect(live.r).toHaveBeenCalledWith({ locale: 'fr', enableI18n: true });
  });

  it('syncs enableI18n toggles in SelfLoadingGTProvider through __gtLive.r without flashing stale slots', async () => {
    const slots = ['Bonjour'];
    const live = createMockLiveSwitch('fr');
    live.r.mockImplementation(async (state) => {
      slots[0] =
        state.enableI18n && state.locale === 'fr' ? 'Bonjour' : 'Hello';
      await live.s(state.enableI18n ? state.locale : 'en');
    });
    (window as LiveWindow).__gtLive = live.runtime;

    let setEnableI18n!: (enabled: boolean) => void;
    function Probe() {
      setEnableI18n = useSetEnableI18n();
      return (
        <output>
          <T _spliced={() => slots[0]}>Hello</T>
        </output>
      );
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(
        <GTProvider locale='fr'>
          <Probe />
        </GTProvider>
      );
    });
    expect(container.textContent).toBe('Bonjour');

    await act(async () => {
      setEnableI18n(false);
    });
    expect(live.r).toHaveBeenLastCalledWith({
      locale: 'fr',
      enableI18n: false,
    });
    expect(container.textContent).toBe('Hello');

    await act(async () => {
      setEnableI18n(true);
    });
    expect(live.r).toHaveBeenLastCalledWith({
      locale: 'fr',
      enableI18n: true,
    });
    expect(container.textContent).toBe('Bonjour');
  });

  it('syncs controlled BrowserGTProvider prop updates for outermost providers only', async () => {
    const live = createMockLiveSwitch('en');
    (window as LiveWindow).__gtLive = live.runtime;

    let setOuterLocale!: (locale: string) => void;
    let setInnerLocale!: (locale: string) => void;
    function App() {
      const [outerLocale, _setOuterLocale] = useState('en');
      const [innerLocale, _setInnerLocale] = useState('en');
      setOuterLocale = _setOuterLocale;
      setInnerLocale = _setInnerLocale;
      return (
        <BrowserGTProvider locale={outerLocale} translations={{}}>
          <BrowserGTProvider locale={innerLocale} translations={{}} />
        </BrowserGTProvider>
      );
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(<App />);
    });
    expect(live.r).not.toHaveBeenCalled();

    await act(async () => {
      setInnerLocale('es');
    });
    expect(live.r).not.toHaveBeenCalled();

    await act(async () => {
      setOuterLocale('fr');
    });
    expect(live.r).toHaveBeenCalledTimes(1);
    expect(live.r).toHaveBeenCalledWith({
      locale: 'fr',
      region: undefined,
      enableI18n: true,
    });
  });

  it('preserves uncontrolled input DOM identity in SplicedT across catalog fallback hit/miss', async () => {
    const live = createMockLiveSwitch('en');
    (window as LiveWindow).__gtLive = live.runtime;

    let setLocale!: (locale: string) => void;
    function Form() {
      setLocale = useSetLocale();
      return (
        <T _spliced={() => null}>
          <input data-testid='field' />
        </T>
      );
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(
        <BrowserGTProvider locale='en' translations={{}}>
          <Form />
        </BrowserGTProvider>
      );
    });
    const inputBefore = container.querySelector('input')!;
    inputBefore.value = 'typed-by-user';

    await act(async () => {
      setLocale('fr');
    });
    const inputAfter = container.querySelector('input')!;
    expect(inputAfter).toBe(inputBefore);
    expect(inputAfter.value).toBe('typed-by-user');
  });

  it('re-renders a component using imported t (with useLocale subscription) when a sibling switches locale', async () => {
    const slots = ['Save'];
    const live = createMockLiveSwitch('en');
    live.r.mockImplementation(async (state) => {
      slots[0] =
        state.enableI18n && state.locale === 'fr' ? 'Enregistrer' : 'Save';
      await live.s(state.enableI18n ? state.locale : 'en');
    });
    (window as LiveWindow).__gtLive = live.runtime;

    await initializeGTSPA({ defaultLocale: 'en', locales: ['en', 'fr'] });

    let setLocale!: (locale: string) => void;
    function Picker() {
      setLocale = useSetLocale();
      return null;
    }
    function SplicedImportedT() {
      useLocale();
      return (
        <output>
          {(t as unknown as (site: object) => string)({
            $_hash: '0123456789abcdef',
            $_tree: 'Save',
            $_spliced: slots[0],
          })}
        </output>
      );
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(
        <>
          <Picker />
          <SplicedImportedT />
        </>
      );
    });
    expect(container.textContent).toBe('Save');

    await act(async () => {
      setLocale('fr');
    });
    expect(container.textContent).toBe('Enregistrer');
  });

  it('updates a provider-free useRegion consumer via setRegion without reloading', async () => {
    const live = createMockLiveSwitch('en');
    (window as LiveWindow).__gtLive = live.runtime;

    await initializeGTSPA({ defaultLocale: 'en', locales: ['en', 'fr'] });

    let setRegion!: (region: string | undefined) => void;
    function Controls() {
      setRegion = useSetRegion();
      return null;
    }
    function RegionBadge() {
      return <output>{useRegion() ?? 'none'}</output>;
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(
        <>
          <Controls />
          <RegionBadge />
        </>
      );
    });
    expect(container.textContent).toBe('none');

    await act(async () => {
      setRegion('CA');
    });
    expect(container.textContent).toBe('CA');
    expect(live.r).toHaveBeenLastCalledWith({
      locale: 'en',
      region: 'CA',
      enableI18n: true,
    });
  });

  it('syncs __gtLive slots inside initializeGTSPA when explicit locale differs from document locale', async () => {
    const live = createMockLiveSwitch('en');
    (window as LiveWindow).__gtLive = live.runtime;

    await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      locale: 'fr',
    });

    expect(live.r).toHaveBeenCalledWith({
      locale: 'fr',
      region: undefined,
      enableI18n: true,
    });
    expect(live.runtime.c?.()).toBe('fr');
  });

  it('renders English source inside nested enableI18n={false} and default-locale providers on a French page', async () => {
    const live = createMockLiveSwitch('fr');
    (window as LiveWindow).__gtLive = live.runtime;

    function SplicedLabel({ id }: { id: string }) {
      const t = useGT();
      return (
        <span data-testid={id}>
          {(t as unknown as (site: object) => string)({
            $_hash: '0123456789abcdef',
            $_tree: 'Hello source',
            $_spliced: 'Bonjour slot',
          })}
        </span>
      );
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(
        <BrowserGTProvider locale='fr' translations={{}}>
          <SplicedLabel id='outer' />
          <BrowserGTProvider locale='fr' enableI18n={false} translations={{}}>
            <SplicedLabel id='disabled' />
          </BrowserGTProvider>
          <BrowserGTProvider locale='en' translations={{}}>
            <SplicedLabel id='defaultLoc' />
          </BrowserGTProvider>
        </BrowserGTProvider>
      );
    });

    expect(container.querySelector('[data-testid="outer"]')?.textContent).toBe(
      'Bonjour slot'
    );
    expect(
      container.querySelector('[data-testid="disabled"]')?.textContent
    ).toBe('Hello source');
    expect(
      container.querySelector('[data-testid="defaultLoc"]')?.textContent
    ).toBe('Hello source');
  });
});
