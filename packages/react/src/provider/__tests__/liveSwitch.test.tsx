// @vitest-environment jsdom
import {
  StrictMode,
  act,
  memo,
  useLayoutEffect,
  type ComponentProps,
} from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { T, Var } from '@generaltranslation/react-core/components';
import { hashContent } from 'gt-i18n/internal';
import {
  useEnableI18n,
  useGT,
  useLocale,
  useSetEnableI18n,
  useSetLocale,
} from '@generaltranslation/react-core/hooks';
import { initializeGTSPA } from '../../setup/initializeGTSPA';
import { GTProvider } from '../GTProvider.client';
import { BrowserGTProvider } from '../BrowserGTProvider';

type LiveRuntime = {
  s: (locale: string) => Promise<void>;
  e: (enabled: boolean) => Promise<void>;
  r: (state: { locale: string; enableI18n: boolean }) => Promise<void>;
  u: (listener: () => void) => () => void;
  v: () => number;
  l: () => string | undefined;
  g: () => boolean | undefined;
  c?: () => string;
};

function createMockLiveSwitch(
  slots: unknown[],
  byLocale: Record<string, unknown[]>
) {
  const subs = new Set<() => void>();
  let ver = 0;
  let switchedLocale: string | undefined;
  let enableOverride: boolean | undefined;
  let activeLocale = 'en';
  const calls: Array<{ method: string; arg: unknown }> = [];

  const notify = () => {
    ver++;
    subs.forEach((fn) => fn());
  };

  const apply = (locale: string) => {
    const next = byLocale[locale];
    if (!next) return;
    for (let i = 0; i < next.length; i++) slots[i] = next[i];
  };

  const runtime: LiveRuntime = {
    s: async (locale: string) => {
      calls.push({ method: 's', arg: locale });
      activeLocale = locale;
      switchedLocale = locale;
      apply(enableOverride === false ? 'en' : locale);
      notify();
    },
    e: async (enabled: boolean) => {
      calls.push({ method: 'e', arg: enabled });
      enableOverride = enabled;
      apply(enabled ? activeLocale : 'en');
      notify();
    },
    r: async (state) => {
      calls.push({ method: 'r', arg: state });
      activeLocale = state.locale;
      switchedLocale = state.locale;
      enableOverride = state.enableI18n;
      apply(state.enableI18n ? state.locale : 'en');
      notify();
    },
    u: (listener) => {
      subs.add(listener);
      return () => subs.delete(listener);
    },
    v: () => ver,
    l: () => switchedLocale,
    g: () => enableOverride,
  };
  return { runtime, calls };
}

function resetI18n() {
  const registry = Reflect.get(globalThis, '__generaltranslation');
  if (registry) Reflect.deleteProperty(registry, 'i18n');
}

describe('liveSwitch React integration', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    resetI18n();
    container = document.createElement('div');
    root = createRoot(container);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    Reflect.deleteProperty(window, '__gtLive');
    Reflect.deleteProperty(window, '__gtR');
    for (const cookie of document.cookie.split(';')) {
      document.cookie = `${cookie.split('=')[0].trim()}=;max-age=0;path=/`;
    }
    resetI18n();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('live-switches SPA without GTProvider including memoized <T> and useGT without reload', async () => {
    const slots: unknown[] = [null, 'Save'];
    const { runtime, calls } = createMockLiveSwitch(slots, {
      en: [null, 'Save'],
      fr: ['Bonjour', 'Enregistrer'],
    });
    (window as unknown as { __gtLive: LiveRuntime }).__gtLive = runtime;
    (window as unknown as { __gtR: LiveRuntime['r'] }).__gtR = (state) =>
      runtime.r(state);

    await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      cacheUrl: null,
      _reload: (state) => {
        void runtime.r(state);
      },
    });

    const MemoCard = memo(function MemoCard() {
      return (
        <p data-testid='memo-t'>
          <T _spliced={() => slots[0] as string | null}>Hello</T>
        </p>
      );
    });

    let setLocale!: (locale: string) => void;
    let setEnableI18n!: (enabled: boolean) => void;

    function App() {
      const t = useGT();
      setLocale = useSetLocale();
      setEnableI18n = useSetEnableI18n();
      return (
        <div>
          <span data-testid='locale'>{useLocale()}</span>
          <span data-testid='enabled'>{String(useEnableI18n())}</span>
          <span data-testid='t-str'>
            {(
              t as unknown as (msg: {
                $_tree: unknown;
                $_spliced: true;
              }) => string
            )({ $_tree: slots[1], $_spliced: true })}
          </span>
          <MemoCard />
        </div>
      );
    }

    await act(async () => {
      root.render(<App />);
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'en'
    );
    expect(container.querySelector('[data-testid="memo-t"]')?.textContent).toBe(
      'Hello'
    );
    expect(container.querySelector('[data-testid="t-str"]')?.textContent).toBe(
      'Save'
    );

    await act(async () => {
      setLocale('fr');
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      method: 'r',
      arg: { locale: 'fr', enableI18n: true },
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'fr'
    );
    expect(container.querySelector('[data-testid="memo-t"]')?.textContent).toBe(
      'Bonjour'
    );
    expect(container.querySelector('[data-testid="t-str"]')?.textContent).toBe(
      'Enregistrer'
    );

    await act(async () => {
      setEnableI18n(false);
    });
    expect(
      container.querySelector('[data-testid="enabled"]')?.textContent
    ).toBe('false');
    expect(container.querySelector('[data-testid="memo-t"]')?.textContent).toBe(
      'Hello'
    );
    expect(container.querySelector('[data-testid="t-str"]')?.textContent).toBe(
      'Save'
    );
  });

  it('awaits window.__gtLive.s() in SelfLoadingGTProvider before committing the new locale', async () => {
    const slots: unknown[] = [null];
    let resolveFr!: () => void;
    const frGate = new Promise<void>((r) => {
      resolveFr = r;
    });
    const { runtime, calls } = createMockLiveSwitch(slots, {
      en: [null],
      fr: ['Bonjour'],
    });
    const baseSwitch = runtime.s;
    runtime.s = async (locale: string) => {
      if (locale === 'fr') await frGate;
      await baseSwitch(locale);
    };
    (window as unknown as { __gtLive: LiveRuntime }).__gtLive = runtime;

    await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      cacheUrl: null,
    });

    let setLocale!: (locale: string) => void;
    function Child() {
      setLocale = useSetLocale();
      return (
        <div>
          <span data-testid='locale'>{useLocale()}</span>
          <span data-testid='t'>
            <T _spliced={() => slots[0] as string | null}>Hello</T>
          </span>
        </div>
      );
    }

    await act(async () => {
      root.render(
        <GTProvider>
          <Child />
        </GTProvider>
      );
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'en'
    );
    expect(container.querySelector('[data-testid="t"]')?.textContent).toBe(
      'Hello'
    );

    await act(async () => {
      setLocale('fr');
    });
    // Still rendering 'en' while liveSwitch is in flight
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'en'
    );

    await act(async () => {
      resolveFr();
      await frGate;
    });
    expect(calls.some((c) => c.method === 's' && c.arg === 'fr')).toBe(true);
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'fr'
    );
    expect(container.querySelector('[data-testid="t"]')?.textContent).toBe(
      'Bonjour'
    );
  });

  it('delegates BrowserGTProvider reload to window.__gtLive.r without calling location.reload', async () => {
    await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      cacheUrl: null,
    });
    const slots: unknown[] = [null];
    const { runtime, calls } = createMockLiveSwitch(slots, {
      en: [null],
      fr: ['Bonjour'],
    });
    (window as unknown as { __gtLive: LiveRuntime }).__gtLive = runtime;

    let setLocale!: (locale: string) => void;
    function Child() {
      setLocale = useSetLocale();
      return (
        <div>
          <span data-testid='locale'>{useLocale()}</span>
          <span data-testid='t'>
            <T _spliced={() => slots[0] as string | null}>Hello</T>
          </span>
        </div>
      );
    }

    await act(async () => {
      root.render(
        <BrowserGTProvider locale='en' translations={{}}>
          <Child />
        </BrowserGTProvider>
      );
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'en'
    );
    expect(container.querySelector('[data-testid="t"]')?.textContent).toBe(
      'Hello'
    );

    await act(async () => {
      setLocale('fr');
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      method: 'r',
      arg: { locale: 'fr', enableI18n: true },
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'fr'
    );
    expect(container.querySelector('[data-testid="t"]')?.textContent).toBe(
      'Bonjour'
    );
  });

  it('keeps sibling and nested GTProviders isolated from global liveSwitch', async () => {
    await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      cacheUrl: null,
    });
    const slots: unknown[] = [null];
    const { runtime, calls } = createMockLiveSwitch(slots, {
      en: [null],
      fr: ['Bonjour'],
    });
    (window as unknown as { __gtLive: LiveRuntime }).__gtLive = runtime;

    function Readout({ id }: { id: string }) {
      return (
        <div data-testid={id}>
          {useLocale()}:{String(useEnableI18n())}
        </div>
      );
    }

    await act(async () => {
      root.render(
        <div>
          <GTProvider locale='en'>
            <Readout id='en-provider' />
          </GTProvider>
          <GTProvider locale='fr'>
            <Readout id='fr-provider' />
          </GTProvider>
        </div>
      );
    });

    expect(calls).toEqual([]);
    expect(
      container.querySelector('[data-testid="en-provider"]')?.textContent
    ).toBe('en:true');
    expect(
      container.querySelector('[data-testid="fr-provider"]')?.textContent
    ).toBe('fr:true');

    // Outermost uncontrolled provider controls global liveSwitch, while nested provider stays isolated
    let setOuterLocale!: (locale: string) => void;
    let setOuterEnable!: (enabled: boolean) => void;
    function OuterControls() {
      setOuterLocale = useSetLocale();
      setOuterEnable = useSetEnableI18n();
      return <Readout id='outer' />;
    }

    await act(async () => {
      root.render(
        <GTProvider>
          <OuterControls />
          <GTProvider locale='en' enableI18n={true}>
            <Readout id='nested-en' />
          </GTProvider>
        </GTProvider>
      );
    });

    expect(calls.filter((c) => c.method === 's')).toEqual([
      { method: 's', arg: 'en' },
    ]);

    await act(async () => {
      setOuterLocale('fr');
    });
    expect(container.querySelector('[data-testid="outer"]')?.textContent).toBe(
      'fr:true'
    );
    expect(
      container.querySelector('[data-testid="nested-en"]')?.textContent
    ).toBe('en:true');

    await act(async () => {
      setOuterEnable(false);
    });
    expect(calls.some((c) => c.method === 'e' && c.arg === false)).toBe(true);
    expect(container.querySelector('[data-testid="outer"]')?.textContent).toBe(
      'fr:false'
    );
    expect(
      container.querySelector('[data-testid="nested-en"]')?.textContent
    ).toBe('en:true');
  });

  it('preserves prior BrowserGTProvider choices across consecutive live-switch updates', async () => {
    await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['en', 'fr', 'zh'],
      cacheUrl: null,
    });
    const slots: unknown[] = [null];
    const { runtime, calls } = createMockLiveSwitch(slots, {
      en: [null],
      fr: ['Bonjour'],
      zh: ['你好'],
    });
    (window as unknown as { __gtLive: LiveRuntime }).__gtLive = runtime;

    let setLocale!: (locale: string) => void;
    let setEnableI18n!: (enabled: boolean) => void;
    function Child() {
      setLocale = useSetLocale();
      setEnableI18n = useSetEnableI18n();
      return (
        <div>
          <span data-testid='locale'>{useLocale()}</span>
          <span data-testid='enabled'>{String(useEnableI18n())}</span>
          <span data-testid='t'>
            <T _spliced={() => slots[0] as string | null}>Hello</T>
          </span>
        </div>
      );
    }

    // 1. en -> fr -> disable -> re-enable stays fr
    await act(async () => {
      root.render(
        <BrowserGTProvider locale='en' translations={{}}>
          <Child />
        </BrowserGTProvider>
      );
    });

    await act(async () => {
      setLocale('fr');
    });
    await act(async () => {
      setEnableI18n(false);
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'fr'
    );
    expect(
      container.querySelector('[data-testid="enabled"]')?.textContent
    ).toBe('false');
    expect(container.querySelector('[data-testid="t"]')?.textContent).toBe(
      'Hello'
    );

    await act(async () => {
      setEnableI18n(true);
    });
    expect(calls.map((c) => c.arg)).toEqual([
      { locale: 'fr', region: undefined, enableI18n: true },
      { locale: 'fr', region: undefined, enableI18n: false },
      { locale: 'fr', region: undefined, enableI18n: true },
    ]);
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'fr'
    );
    expect(container.querySelector('[data-testid="t"]')?.textContent).toBe(
      'Bonjour'
    );

    // 2. disable -> setLocale('zh') keeps enableI18n: false while updating locale to 'zh'
    calls.length = 0;
    await act(async () => {
      setEnableI18n(false);
    });
    await act(async () => {
      setLocale('zh');
    });
    expect(calls.map((c) => c.arg)).toEqual([
      { locale: 'fr', region: undefined, enableI18n: false },
      { locale: 'zh', region: undefined, enableI18n: false },
    ]);
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'zh'
    );
    expect(
      container.querySelector('[data-testid="enabled"]')?.textContent
    ).toBe('false');
    expect(container.querySelector('[data-testid="t"]')?.textContent).toBe(
      'Hello'
    );

    // 3. New props from parent reset the live override
    await act(async () => {
      root.render(
        <BrowserGTProvider locale='fr' enableI18n={true} translations={{}}>
          <Child />
        </BrowserGTProvider>
      );
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'fr'
    );
    expect(
      container.querySelector('[data-testid="enabled"]')?.textContent
    ).toBe('true');
  });

  it('switches spliced slots for a single controlled outermost GTProvider and isolates nested controlled providers', async () => {
    await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      cacheUrl: null,
    });
    const slots: unknown[] = [null];
    const { runtime, calls } = createMockLiveSwitch(slots, {
      en: [null],
      fr: ['Bonjour'],
    });
    (window as unknown as { __gtLive: LiveRuntime }).__gtLive = runtime;

    function Child({ id }: { id: string }) {
      return (
        <div data-testid={id}>
          <span data-testid={`${id}-locale`}>{useLocale()}</span>
          <span data-testid={`${id}-t`}>
            <T _spliced={() => slots[0] as string | null}>Hello</T>
          </span>
        </div>
      );
    }

    await act(async () => {
      root.render(
        <GTProvider locale='fr'>
          <Child id='solo' />
        </GTProvider>
      );
    });

    expect(calls).toEqual([{ method: 's', arg: 'fr' }]);
    expect(
      container.querySelector('[data-testid="solo-locale"]')?.textContent
    ).toBe('fr');
    expect(container.querySelector('[data-testid="solo-t"]')?.textContent).toBe(
      'Bonjour'
    );

    calls.length = 0;
    await act(async () => {
      root.render(
        <GTProvider locale='en'>
          <Child id='outer' />
          <GTProvider locale='fr'>
            <Child id='inner' />
          </GTProvider>
        </GTProvider>
      );
    });

    expect(calls).toEqual([{ method: 's', arg: 'en' }]);
    expect(
      container.querySelector('[data-testid="outer-locale"]')?.textContent
    ).toBe('en');
    expect(
      container.querySelector('[data-testid="outer-t"]')?.textContent
    ).toBe('Hello');
    expect(
      container.querySelector('[data-testid="inner-locale"]')?.textContent
    ).toBe('fr');

    // French outer provider with an English nested provider renders each requested language
    calls.length = 0;
    await act(async () => {
      root.render(
        <GTProvider locale='fr'>
          <Child id='outer' />
          <GTProvider locale='en'>
            <Child id='inner' />
          </GTProvider>
        </GTProvider>
      );
    });
    expect(calls).toEqual([{ method: 's', arg: 'fr' }]);
    expect(
      container.querySelector('[data-testid="outer-locale"]')?.textContent
    ).toBe('fr');
    expect(
      container.querySelector('[data-testid="outer-t"]')?.textContent
    ).toBe('Bonjour');
    expect(
      container.querySelector('[data-testid="inner-locale"]')?.textContent
    ).toBe('en');
    expect(
      container.querySelector('[data-testid="inner-t"]')?.textContent
    ).toBe('Hello');
  });

  it('syncs the remaining provider locale and enableI18n when a sibling root provider unmounts', async () => {
    await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      cacheUrl: null,
    });
    const slots: unknown[] = [null];
    const { runtime, calls } = createMockLiveSwitch(slots, {
      en: [null],
      fr: ['Bonjour'],
    });
    (window as unknown as { __gtLive: LiveRuntime }).__gtLive = runtime;

    let setFirstLocale!: (locale: string) => void;
    let setFirstEnableI18n!: (enabled: boolean) => void;
    function FirstChild() {
      setFirstLocale = useSetLocale();
      setFirstEnableI18n = useSetEnableI18n();
      return (
        <div>
          <span data-testid='a-locale'>{useLocale()}</span>
          <span data-testid='a-enabled'>{String(useEnableI18n())}</span>
          <span data-testid='a-t'>
            <T _spliced={() => slots[0] as string | null}>Hello</T>
          </span>
        </div>
      );
    }

    await act(async () => {
      root.render(
        <>
          <GTProvider>
            <FirstChild />
          </GTProvider>
          <GTProvider>
            <span data-testid='b' />
          </GTProvider>
        </>
      );
    });

    // While both siblings are mounted, neither mutates global slots
    await act(async () => {
      setFirstLocale('fr');
    });
    expect(calls).toEqual([]);
    expect(
      container.querySelector('[data-testid="a-locale"]')?.textContent
    ).toBe('fr');
    expect(container.querySelector('[data-testid="a-t"]')?.textContent).toBe(
      'Hello'
    );

    // Unmounting sibling B makes sibling A solo and syncs both locale and enableI18n
    await act(async () => {
      root.render(
        <GTProvider>
          <FirstChild />
        </GTProvider>
      );
    });
    expect(calls).toEqual([
      { method: 's', arg: 'fr' },
      { method: 'e', arg: true },
    ]);
    expect(container.querySelector('[data-testid="a-t"]')?.textContent).toBe(
      'Bonjour'
    );

    // Also verify enableI18n changed while sibling mounted syncs after sibling unmounts
    calls.length = 0;
    await act(async () => {
      root.render(
        <>
          <GTProvider>
            <FirstChild />
          </GTProvider>
          <GTProvider>
            <span data-testid='b' />
          </GTProvider>
        </>
      );
    });
    await act(async () => {
      setFirstEnableI18n(false);
    });
    expect(calls).toEqual([]);

    await act(async () => {
      root.render(
        <GTProvider>
          <FirstChild />
        </GTProvider>
      );
    });
    expect(calls).toContainEqual({ method: 'e', arg: false });
    expect(container.querySelector('[data-testid="a-t"]')?.textContent).toBe(
      'Hello'
    );
  });

  it('clears BrowserGTProvider override when props change and return to an earlier value', async () => {
    await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['en', 'fr', 'zh'],
      cacheUrl: null,
    });
    const slots: unknown[] = [null];
    const { runtime } = createMockLiveSwitch(slots, {
      en: [null],
      fr: ['Bonjour'],
      zh: ['你好'],
    });
    (window as unknown as { __gtLive: LiveRuntime }).__gtLive = runtime;

    let setLocale!: (locale: string) => void;
    function Child() {
      setLocale = useSetLocale();
      return <span data-testid='locale'>{useLocale()}</span>;
    }

    await act(async () => {
      root.render(
        <BrowserGTProvider locale='en' translations={{}}>
          <Child />
        </BrowserGTProvider>
      );
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'en'
    );

    await act(async () => {
      setLocale('fr');
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'fr'
    );

    await act(async () => {
      root.render(
        <BrowserGTProvider locale='zh' translations={{}}>
          <Child />
        </BrowserGTProvider>
      );
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'zh'
    );

    await act(async () => {
      root.render(
        <BrowserGTProvider locale='en' translations={{}}>
          <Child />
        </BrowserGTProvider>
      );
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'en'
    );
  });

  it('waits for async live.r before publishing BrowserGTProvider conditions and preserves rapid consecutive updates', async () => {
    await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['en', 'fr', 'zh'],
      cacheUrl: null,
    });
    const slots: unknown[] = [null];
    const { runtime, calls } = createMockLiveSwitch(slots, {
      en: [null],
      fr: ['Bonjour'],
      zh: ['你好'],
    });
    const baseReload = runtime.r;
    let runtimeSeq = 0;
    const requested: Array<{ locale: string; enableI18n: boolean }> = [];
    const gates: Array<() => void> = [];
    runtime.r = async (state) => {
      const mySeq = ++runtimeSeq;
      requested.push(state);
      await new Promise<void>((resolve) => {
        gates.push(resolve);
      });
      if (mySeq !== runtimeSeq) return;
      await baseReload(state);
    };
    (window as unknown as { __gtLive: LiveRuntime }).__gtLive = runtime;

    let setLocale!: (locale: string) => void;
    let setEnableI18n!: (enabled: boolean) => void;
    function Child() {
      setLocale = useSetLocale();
      setEnableI18n = useSetEnableI18n();
      return (
        <div>
          <span data-testid='locale'>{useLocale()}</span>
          <span data-testid='enabled'>{String(useEnableI18n())}</span>
          <span data-testid='t'>
            <T _spliced={() => slots[0] as string | null}>Hello</T>
          </span>
        </div>
      );
    }

    await act(async () => {
      root.render(
        <BrowserGTProvider locale='en' translations={{}}>
          <Child />
        </BrowserGTProvider>
      );
    });

    // 1. Deferred live.r: locale stays 'en' beside 'Hello' until promise resolves
    await act(async () => {
      setLocale('fr');
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'en'
    );
    expect(container.querySelector('[data-testid="t"]')?.textContent).toBe(
      'Hello'
    );

    await act(async () => {
      gates.shift()!();
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'fr'
    );
    expect(container.querySelector('[data-testid="t"]')?.textContent).toBe(
      'Bonjour'
    );

    // 2. Rapid consecutive setEnableI18n(false) then setLocale('zh') while first promise is pending
    calls.length = 0;
    requested.length = 0;
    await act(async () => {
      setEnableI18n(false);
      setLocale('zh');
    });
    expect(gates).toHaveLength(2);
    // Resolving the first stale promise must not publish intermediate state
    await act(async () => {
      gates.shift()!();
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'fr'
    );
    expect(
      container.querySelector('[data-testid="enabled"]')?.textContent
    ).toBe('true');

    await act(async () => {
      gates.shift()!();
    });
    expect(requested).toEqual([
      { locale: 'fr', region: undefined, enableI18n: false },
      { locale: 'zh', region: undefined, enableI18n: false },
    ]);
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'zh'
    );
    expect(
      container.querySelector('[data-testid="enabled"]')?.textContent
    ).toBe('false');
    expect(container.querySelector('[data-testid="t"]')?.textContent).toBe(
      'Hello'
    );

    // 3. Parent prop update after completed local switch and while async switch is pending
    //    synchronizes slots to authoritative props and supersedes older runtime requests
    await act(async () => {
      setLocale('fr');
    });
    expect(gates).toHaveLength(1);
    const frGate = gates.shift()!;

    await act(async () => {
      root.render(
        <BrowserGTProvider locale='zh' enableI18n={true} translations={{}}>
          <Child />
        </BrowserGTProvider>
      );
    });
    expect(gates).toHaveLength(1);
    const zhGate = gates.shift()!;

    // Resolve zh first, then resolve delayed stale fr response afterwards: zh and 你好 must stick
    await act(async () => {
      zhGate();
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'zh'
    );
    expect(container.querySelector('[data-testid="t"]')?.textContent).toBe(
      '你好'
    );

    await act(async () => {
      frGate();
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'zh'
    );
    expect(container.querySelector('[data-testid="t"]')?.textContent).toBe(
      '你好'
    );

    // Completed local switch to fr followed by parent prop update to zh updates both locale and text
    await act(async () => {
      setLocale('fr');
    });
    await act(async () => {
      gates.shift()!();
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'fr'
    );
    expect(container.querySelector('[data-testid="t"]')?.textContent).toBe(
      'Bonjour'
    );

    await act(async () => {
      root.render(
        <BrowserGTProvider locale='en' enableI18n={true} translations={{}}>
          <Child />
        </BrowserGTProvider>
      );
    });
    await act(async () => {
      gates.shift()!();
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'en'
    );
    expect(
      container.querySelector('[data-testid="enabled"]')?.textContent
    ).toBe('true');
    expect(container.querySelector('[data-testid="t"]')?.textContent).toBe(
      'Hello'
    );
  });

  it('publishes deferred catalogs under StrictMode and when removing a sibling alongside a locale change', async () => {
    let resolveFr!: (catalog: Record<string, unknown>) => void;
    const frPromise = new Promise<Record<string, unknown>>((resolve) => {
      resolveFr = resolve;
    });
    const helloHash = hashContent('Hello', { $format: 'JSX' });
    await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      cacheUrl: null,
      loadTranslations: (locale) =>
        locale === 'fr' ? frPromise : Promise.resolve({}),
    });
    delete (window as unknown as { __gtLive?: LiveRuntime }).__gtLive;

    function Child() {
      return (
        <div>
          <span data-testid='locale'>{useLocale()}</span>
          <span data-testid='t'>
            <T>Hello</T>
          </span>
        </div>
      );
    }

    await act(async () => {
      root.render(
        <StrictMode>
          <GTProvider
            locale='fr'
            fallback={<span data-testid='fb'>Loading</span>}
          >
            <Child />
          </GTProvider>
        </StrictMode>
      );
    });
    expect(container.querySelector('[data-testid="fb"]')?.textContent).toBe(
      'Loading'
    );

    await act(async () => {
      resolveFr({ [helloHash]: 'Bonjour' });
      await frPromise;
    });
    expect(container.querySelector('[data-testid="fb"]')).toBeNull();
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'fr'
    );
    expect(container.querySelector('[data-testid="t"]')?.textContent).toBe(
      'Bonjour'
    );

    // Outside StrictMode: simultaneous sibling removal and locale change en -> fr
    resetI18n();
    let resolveFr2!: (catalog: Record<string, unknown>) => void;
    const frPromise2 = new Promise<Record<string, unknown>>((resolve) => {
      resolveFr2 = resolve;
    });
    await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      cacheUrl: null,
      loadTranslations: (locale) =>
        locale === 'fr' ? frPromise2 : Promise.resolve({}),
    });

    await act(async () => {
      root.render(
        <>
          <GTProvider locale='en'>
            <Child />
          </GTProvider>
          <GTProvider locale='en'>
            <span data-testid='sib' />
          </GTProvider>
        </>
      );
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'en'
    );

    await act(async () => {
      root.render(
        <GTProvider locale='fr'>
          <Child />
        </GTProvider>
      );
    });
    await act(async () => {
      resolveFr2({ [helloHash]: 'Bonjour' });
      await frPromise2;
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(
      'fr'
    );
    expect(container.querySelector('[data-testid="t"]')?.textContent).toBe(
      'Bonjour'
    );
  });

  it('uses provider catalog on initial non-default slot mismatch and preserves uncontrolled input state across switches', async () => {
    const helloHash = hashContent('Hello', { $format: 'JSX' });
    await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['en', 'fr', 'de'],
      cacheUrl: null,
    });

    // Initial French document where l() is undefined until a switch, while c() reports applied slot locale 'fr'
    const slots: unknown[] = ['Bonjour'];
    const subs = new Set<() => void>();
    let ver = 0;
    let appliedLocale = 'fr';
    let switchedLocale: string | undefined;
    let releaseSwitch: (() => void) | undefined;
    const runtime: LiveRuntime = {
      s: async (locale) => {
        await new Promise<void>((resolve) => {
          releaseSwitch = resolve;
        });
        appliedLocale = locale;
        switchedLocale = locale;
        slots[0] = locale === 'de' ? 'Hallo' : 'Bonjour';
        ver++;
        subs.forEach((fn) => fn());
      },
      e: async () => {},
      r: async () => {},
      u: (fn) => {
        subs.add(fn);
        return () => subs.delete(fn);
      },
      v: () => ver,
      l: () => switchedLocale,
      g: () => undefined,
      c: () => appliedLocale,
    };
    (window as unknown as { __gtLive: LiveRuntime }).__gtLive = runtime;

    await act(async () => {
      root.render(
        <GTProvider
          locale='fr'
          translations={{ fr: { [helloHash]: 'Bonjour' } }}
        >
          <span data-testid='outer'>
            <T _spliced={() => slots[0] as string}>Hello</T>
          </span>
          <GTProvider
            locale='de'
            translations={{ de: { [helloHash]: 'Hallo' } }}
          >
            <span data-testid='inner'>
              <T _spliced={() => slots[0] as string}>Hello</T>
            </span>
          </GTProvider>
        </GTProvider>
      );
    });
    expect(container.querySelector('[data-testid="outer"]')?.textContent).toBe(
      'Bonjour'
    );
    expect(container.querySelector('[data-testid="inner"]')?.textContent).toBe(
      'Hallo'
    );

    // Uncontrolled input inside a spliced <T> must not remount when provider locale moves ahead of chunk slots
    // (both on a catalog hit and on a catalog miss while slots lag)
    const inputSourceTree = { c: ['Hello ', { i: 2, v: 'v' }], i: 1, t: 'div' };
    const inputHash = hashContent(inputSourceTree, { $format: 'JSX' });
    const frInputTree = { c: ['Bonjour ', { i: 2, v: 'v' }], i: 1, t: 'div' };
    const deInputTree = { c: ['Hallo ', { i: 2, v: 'v' }], i: 1, t: 'div' };
    const inputSlots: unknown[] = [deInputTree];
    appliedLocale = 'de';
    const renderInputTree = (
      key: string,
      locale: string,
      translations: ComponentProps<typeof GTProvider>['translations']
    ) => (
      <GTProvider
        key={key}
        locale={locale}
        translations={translations}
        _syncConditions={false}
      >
        <div data-testid='input-wrap'>
          <T _spliced={() => inputSlots[0] as never}>
            <div>
              {'Hello '}
              <Var>
                <input data-testid='name-input' />
              </Var>
            </div>
          </T>
        </div>
      </GTProvider>
    );

    // 1. Catalog hit while slots lag: renders French immediately and keeps DOM input & typed value
    await act(async () => {
      root.render(
        renderInputTree('hit', 'de', {
          de: {},
          fr: { [inputHash]: frInputTree },
        })
      );
    });
    const hitInput = container.querySelector(
      '[data-testid="name-input"]'
    ) as HTMLInputElement;
    hitInput.value = 'Ada';
    expect(
      container.querySelector('[data-testid="input-wrap"]')?.textContent
    ).toBe('Hallo ');

    await act(async () => {
      root.render(
        renderInputTree('hit', 'fr', {
          de: {},
          fr: { [inputHash]: frInputTree },
        })
      );
    });
    expect(
      container.querySelector('[data-testid="input-wrap"]')?.textContent
    ).toBe('Bonjour ');
    expect(container.querySelector('[data-testid="name-input"]')).toBe(
      hitInput
    );
    expect(hitInput.value).toBe('Ada');

    await act(async () => {
      appliedLocale = 'fr';
      inputSlots[0] = frInputTree;
      ver++;
      subs.forEach((fn) => fn());
    });
    expect(
      container.querySelector('[data-testid="input-wrap"]')?.textContent
    ).toBe('Bonjour ');
    expect(container.querySelector('[data-testid="name-input"]')).toBe(
      hitInput
    );
    expect(hitInput.value).toBe('Ada');

    // 2. Genuine catalog miss while slots lag: falls back to source text and still preserves DOM input & value
    resetI18n();
    await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['en', 'fr', 'de'],
      cacheUrl: null,
    });
    appliedLocale = 'de';
    inputSlots[0] = deInputTree;
    await act(async () => {
      root.render(renderInputTree('miss', 'de', { de: {}, fr: {} }));
    });
    const missInput = container.querySelector(
      '[data-testid="name-input"]'
    ) as HTMLInputElement;
    missInput.value = 'Ada';
    expect(
      container.querySelector('[data-testid="input-wrap"]')?.textContent
    ).toBe('Hallo ');

    await act(async () => {
      root.render(renderInputTree('miss', 'fr', { de: {}, fr: {} }));
    });
    expect(
      container.querySelector('[data-testid="input-wrap"]')?.textContent
    ).toBe('Hello ');
    expect(container.querySelector('[data-testid="name-input"]')).toBe(
      missInput
    );
    expect(missInput.value).toBe('Ada');

    await act(async () => {
      appliedLocale = 'fr';
      inputSlots[0] = frInputTree;
      ver++;
      subs.forEach((fn) => fn());
    });
    expect(
      container.querySelector('[data-testid="input-wrap"]')?.textContent
    ).toBe('Bonjour ');
    expect(container.querySelector('[data-testid="name-input"]')).toBe(
      missInput
    );
    expect(missInput.value).toBe('Ada');
    void releaseSwitch;
  });

  it('honors nested provider locale for compiler-spliced useGT() calls while preserving outer slots', async () => {
    const msgHash = hashContent('Hello', { $format: 'MESSAGE_TREE' });
    await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['en', 'fr', 'de'],
      cacheUrl: null,
    });
    const slots: unknown[] = ['Bonjour'];
    const subs = new Set<() => void>();
    const ver = 0;
    const runtime: LiveRuntime = {
      s: async () => {},
      e: async () => {},
      r: async () => {},
      u: (fn) => {
        subs.add(fn);
        return () => subs.delete(fn);
      },
      v: () => ver,
      l: () => undefined,
      g: () => undefined,
      c: () => 'fr',
    };
    (window as unknown as { __gtLive: LiveRuntime }).__gtLive = runtime;

    function Readout({ id }: { id: string }) {
      const t = useGT();
      const spliced = (t as unknown as (site: unknown) => string)({
        $_hash: msgHash,
        $_tree: slots[0],
        $_spliced: true,
      });
      return (
        <div>
          <span data-testid={`${id}-spliced-gt`}>{spliced}</span>
          <span data-testid={`${id}-tagged-gt`}>{t`Hello`}</span>
        </div>
      );
    }

    const catalogs = {
      fr: { [msgHash]: 'Bonjour' },
      de: { [msgHash]: 'Hallo' },
    };

    const renderNested = (innerLocale: string) => (
      <GTProvider locale='fr' translations={catalogs}>
        <Readout id='parent' />
        <GTProvider locale={innerLocale} translations={catalogs}>
          <Readout id='child' />
        </GTProvider>
      </GTProvider>
    );

    await act(async () => {
      root.render(renderNested('fr'));
    });
    expect(
      container.querySelector('[data-testid="parent-spliced-gt"]')?.textContent
    ).toBe('Bonjour');
    expect(
      container.querySelector('[data-testid="child-spliced-gt"]')?.textContent
    ).toBe('Bonjour');

    await act(async () => {
      root.render(renderNested('de'));
    });
    expect(
      container.querySelector('[data-testid="parent-spliced-gt"]')?.textContent
    ).toBe('Bonjour');
    expect(
      container.querySelector('[data-testid="child-spliced-gt"]')?.textContent
    ).toBe('Hallo');
    expect(
      container.querySelector('[data-testid="child-tagged-gt"]')?.textContent
    ).toBe('Hallo');
  });

  it('confines nested BrowserGTProvider enableI18n prop changes to its own subtree', async () => {
    await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      cacheUrl: null,
    });
    const slots: unknown[] = ['Bonjour'];
    const { runtime, calls } = createMockLiveSwitch(slots, {
      en: [null],
      fr: ['Bonjour'],
    });
    (window as unknown as { __gtLive: LiveRuntime }).__gtLive = runtime;

    function RenderPair({ innerEnabled }: { innerEnabled: boolean }) {
      return (
        <GTProvider locale='fr' translations={{}}>
          <span data-testid='parent-t'>
            <T _spliced={() => slots[0] as string | null}>Hello</T>
          </span>
          <GTProvider locale='fr' enableI18n={innerEnabled} translations={{}}>
            <span data-testid='child-t'>
              <T _spliced={() => slots[0] as string | null}>Hello</T>
            </span>
          </GTProvider>
        </GTProvider>
      );
    }

    await act(async () => {
      root.render(<RenderPair innerEnabled={true} />);
    });
    expect(
      container.querySelector('[data-testid="parent-t"]')?.textContent
    ).toBe('Bonjour');
    expect(
      container.querySelector('[data-testid="child-t"]')?.textContent
    ).toBe('Bonjour');

    calls.length = 0;
    await act(async () => {
      root.render(<RenderPair innerEnabled={false} />);
    });
    expect(calls).toEqual([]);
    expect(
      container.querySelector('[data-testid="parent-t"]')?.textContent
    ).toBe('Bonjour');
    expect(
      container.querySelector('[data-testid="child-t"]')?.textContent
    ).toBe('Hello');
  });

  it('commits children on first mount without flashing fallback when __gtLive.c() already matches the requested locale, while still waiting on slot mismatch', async () => {
    await initializeGTSPA({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      cacheUrl: null,
      loadTranslations: () => Promise.resolve({}),
    });
    const slots: unknown[] = [null];
    let appliedLocale = 'en';
    let releaseFr!: () => void;
    const frGate = new Promise<void>((resolve) => {
      releaseFr = resolve;
    });
    const subs = new Set<() => void>();
    let ver = 0;
    const runtime: LiveRuntime = {
      s: async (locale: string) => {
        if (locale === 'fr') await frGate;
        appliedLocale = locale;
        slots[0] = locale === 'fr' ? 'Bonjour' : null;
        ver++;
        subs.forEach((fn) => fn());
      },
      e: async () => {},
      r: async () => {},
      u: (fn) => {
        subs.add(fn);
        return () => subs.delete(fn);
      },
      v: () => ver,
      l: () => undefined,
      g: () => undefined,
      c: () => appliedLocale,
    };
    (window as unknown as { __gtLive: LiveRuntime }).__gtLive = runtime;

    const mounted: string[] = [];
    function Fallback() {
      useLayoutEffect(() => {
        mounted.push('fallback');
      }, []);
      return <span data-testid='fallback'>Loading</span>;
    }
    function Child() {
      useLayoutEffect(() => {
        mounted.push('child');
      }, []);
      return (
        <span data-testid='child'>
          <T _spliced={() => slots[0] as string | null}>Hello</T>
        </span>
      );
    }

    // Slot locale, requested locale, and default locale are all 'en': only child mounts, never fallback.
    act(() => {
      root.render(
        <GTProvider locale='en' fallback={<Fallback />}>
          <Child />
        </GTProvider>
      );
    });
    expect(mounted).toEqual(['child']);
    expect(container.querySelector('[data-testid="child"]')?.textContent).toBe(
      'Hello'
    );
    expect(container.querySelector('[data-testid="fallback"]')).toBeNull();

    // When slots are still 'en' and a new provider mounts requesting 'fr' (even with catalog ready),
    // fallback mounts until __gtLive.s('fr') resolves.
    mounted.length = 0;
    await act(async () => {
      root.render(
        <GTProvider key='fr-mount' locale='fr' fallback={<Fallback />}>
          <Child />
        </GTProvider>
      );
    });
    expect(mounted).toEqual(['fallback']);
    expect(
      container.querySelector('[data-testid="fallback"]')?.textContent
    ).toBe('Loading');

    await act(async () => {
      releaseFr();
      await frGate;
    });
    expect(mounted).toEqual(['fallback', 'child']);
    expect(container.querySelector('[data-testid="child"]')?.textContent).toBe(
      'Bonjour'
    );
  });
});
