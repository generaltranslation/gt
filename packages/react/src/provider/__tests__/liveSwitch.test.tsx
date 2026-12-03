// @vitest-environment jsdom
import { StrictMode, act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { T } from '@generaltranslation/react-core/components';
import {
  useEnableI18n,
  useLocale,
  useSetEnableI18n,
  useSetLocale,
} from '@generaltranslation/react-core/hooks';
import {
  ReactI18nCache,
  initializeI18nConfig,
  setReactI18nCache,
} from '@generaltranslation/react-core/pure';
import { BrowserConditionStore } from '../../condition-store/BrowserConditionStore';
import { BrowserGTProvider } from '../BrowserGTProvider';
import { GTProvider } from '../GTProvider.client';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type LiveSwitchRuntime = {
  s?: (locale: string) => Promise<void>;
  e?: (enabled: boolean) => Promise<void>;
  r?: (state: {
    locale: string;
    region?: string | undefined;
    enableI18n: boolean;
  }) => Promise<unknown> | void;
  u?: (listener: () => void) => () => void;
  v?: () => number;
  l?: () => string | undefined;
  g?: () => boolean | undefined;
  c?: () => string;
};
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
    expect(live.s).not.toHaveBeenCalled();

    await act(async () => {
      setShowSecond(false);
    });
    expect(live.s).toHaveBeenCalledWith('fr');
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
});
