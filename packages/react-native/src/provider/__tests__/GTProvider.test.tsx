// @vitest-environment jsdom
import { hashSource } from 'generaltranslation/id';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useGT,
  useLocale,
  useSetLocale,
} from '@generaltranslation/react-core/hooks';
import { defaultLocaleCookieName as localeStoreKey } from '@generaltranslation/web/cookies';

// Native storage that, like Android's, can apply a write some time after it is made.
const native = vi.hoisted(() => ({
  store: new Map<string, string>(),
  pending: [] as (() => void)[],
  late: false,
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  TurboModuleRegistry: { getEnforcing: vi.fn(), get: vi.fn() },
  ActivityIndicator: 'progress',
  StyleSheet: { create: (styles: unknown) => styles },
  View: 'div',
}));
vi.mock('../../utils/getNativeLocales', () => ({
  getNativeLocales: () => ['de-DE'],
}));
vi.mock('../../utils/nativeStore', () => ({
  nativeStoreGet: (key: string) => native.store.get(key) ?? null,
  nativeStoreSet: (key: string, value: string) => {
    const write = () => native.store.set(key, value);
    if (native.late) native.pending.push(write);
    else write();
  },
}));

const { GTProvider } = await import('../GTProvider');
const { initializeGT } = await import('../../setup/initializeGT');
const { getLocale } = await import('../../utils/getLocale');

const key = hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' });
const catalogs: Record<string, Record<string, string>> = {
  de: { [key]: 'Speichern' },
  es: { [key]: 'Guardar' },
  fr: { [key]: 'Enregistrer' },
};

// Locales whose translations wait for the test to release them.
const held = new Map<string, () => void>();
let hold = false;
const loading = (locale: string) =>
  vi.waitFor(() => expect(held.has(locale)).toBe(true));
const loadTranslations = vi.fn(async (locale: string) => {
  if (hold) await new Promise<void>((resolve) => held.set(locale, resolve));
  return catalogs[locale] ?? {};
});

let setLocale: ReturnType<typeof useSetLocale>;

function Probe() {
  const t = useGT();
  setLocale = useSetLocale();
  return <output>{`${useLocale()}:${t`Save`}`}</output>;
}

describe('GTProvider', () => {
  let root: Root;
  let container: HTMLDivElement;
  const shown = () => container.textContent;

  /** As the app starting: the setup reads what native storage holds when it creates the condition store. */
  const setUp = () =>
    initializeGT({
      defaultLocale: 'en',
      locales: ['en', 'de', 'es', 'fr'],
      loadTranslations,
    });

  async function render(props: { locale?: string } = {}) {
    await act(async () => {
      root.render(
        <GTProvider {...props} fallback='Loading'>
          <Probe />
        </GTProvider>
      );
    });
  }

  beforeEach(() => {
    Reflect.deleteProperty(
      Reflect.get(globalThis, '__generaltranslation') ?? {},
      'i18n'
    );
    native.store.clear();
    native.pending.length = 0;
    native.late = false;
    held.clear();
    hold = false;
    loadTranslations.mockClear();
    setUp();
    container = document.createElement('div');
    root = createRoot(container);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('starts in the saved locale, else the language of the device, behind the fallback', async () => {
    hold = true;
    await render();
    await loading('de');
    expect(shown()).toBe('Loading');
    await act(async () => held.get('de')!());
    expect(shown()).toBe('de:Speichern');

    // As the app starting again, with a locale saved.
    native.store.set(localeStoreKey, 'fr');
    hold = false;
    await act(async () => root.unmount());
    setUp();
    root = createRoot(container);
    await render();
    expect(shown()).toBe('fr:Enregistrer');
  });

  it('changes locale at once and saves it, though native storage writes late', async () => {
    native.late = true;
    await render();

    await act(async () => setLocale('fr'));
    expect(shown()).toBe('fr:Enregistrer');

    native.pending.forEach((write) => write());
    expect(native.store.get(localeStoreKey)).toBe('fr');
  });

  it.each([
    ['its setter', () => act(async () => setLocale('fr'))],
    ['the locale prop', () => render({ locale: 'fr' })],
  ])(
    'keeps the current locale on screen while a change through %s loads',
    async (_, change) => {
      await render();
      hold = true;

      await change();
      await loading('fr');
      expect(shown()).toBe('de:Speichern');

      await act(async () => held.get('fr')!());
      expect(shown()).toBe('fr:Enregistrer');
    }
  );

  it('keeps the locale on screen when the next one fails to load, and loads it when it is chosen again', async () => {
    await render();
    loadTranslations.mockRejectedValueOnce(new Error('offline'));

    await act(async () => setLocale('fr'));
    expect(shown()).toBe('de:Speichern');
    expect(native.store.has(localeStoreKey)).toBe(false);

    await act(async () => setLocale('fr'));
    expect(shown()).toBe('fr:Enregistrer');
  });

  it('renders the locale prop whatever its setter is given, and saves nothing', async () => {
    await render({ locale: 'de' });

    await act(async () => setLocale('fr'));

    expect(shown()).toBe('de:Speichern');
    expect(native.store.has(localeStoreKey)).toBe(false);
  });

  it('gives getLocale() the locale of the store, whatever a provider is told to render, and the saved one where it is asked for', async () => {
    native.store.set(localeStoreKey, 'es');
    setUp();
    expect(getLocale()).toBe('es');

    await render({ locale: 'fr' });

    expect(shown()).toBe('fr:Enregistrer');
    expect(getLocale()).toBe('es');
    native.store.set(localeStoreKey, 'de');
    expect(getLocale({ localeStoreKey })).toBe('de');
  });
});
