// @vitest-environment jsdom
import { act, Suspense, useState, type ReactNode } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { hashSource } from 'generaltranslation/id';
import { internalInitializeGTSRA } from '@generaltranslation/react-core/pure';
import {
  GTProvider,
  GTSegment,
  useGT,
  type SharedGTProviderProps,
} from 'gt-react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SegmentSeed } from '../client-seed-boundary';

const renderer = vi.hoisted(() => {
  process.env._GENERALTRANSLATION_SPLIT_TRANSLATIONS = 'true';
  return { browser: false };
});

// Under jsdom, gt-react resolves to its server entry. Its browser GTProvider
// differs in the store it gives InternalGTProvider, which falls back to the
// shared cache, as this one does.
vi.mock('gt-react', async (importOriginal) => {
  const gtReact = await importOriginal<typeof import('gt-react')>();
  const { InternalGTProvider } =
    await import('@generaltranslation/react-core/components');
  const { I18nStore } = await import('@generaltranslation/react-core/pure');
  function BrowserGTProvider(props: SharedGTProviderProps) {
    const [i18nStore] = useState(() => new I18nStore());
    return (
      <InternalGTProvider
        {...props}
        setLocale={() => {}}
        i18nStore={i18nStore}
      />
    );
  }
  return {
    ...gtReact,
    GTProvider: (props: SharedGTProviderProps) =>
      renderer.browser ? (
        <BrowserGTProvider {...props} />
      ) : (
        <gtReact.GTProvider {...props} />
      ),
  };
});

const { Client_TranslationsSeed, useSegmentSeeds } =
  await import('../client-seed-boundary');
const { GTProvider: SeededGTProvider } =
  await import('../../provider/SeededGTProvider');
const { GTProvider: CompatGTProvider } =
  await import('../../compat/SeededGTProvider');

const SAVE = hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' });

function Save() {
  const t = useGT();
  return <output>{t`Save`}</output>;
}

/** A seed whose locale and translations the test settles, as a request does. */
function deferred() {
  let resolve!: (seed: SegmentSeed) => void;
  const promise = new Promise<SegmentSeed>((settle) => (resolve = settle));
  return { promise, resolve };
}

const french: SegmentSeed = {
  locale: 'fr',
  translations: { [SAVE]: 'Enregistrer' },
};

/** A seed that has arrived, as React marks the promises it has read. */
const arrived = (seed: SegmentSeed) =>
  Object.assign(Promise.resolve(seed), { status: 'fulfilled', value: seed });

function renderOnServer(node: ReactNode): string {
  renderer.browser = false;
  return renderToString(node);
}

describe('Client_TranslationsSeed', () => {
  let root: Root | undefined;
  let container: HTMLDivElement;
  const shown = () =>
    Array.from(container.querySelectorAll('output'), (o) => o.textContent);

  function initialize() {
    Reflect.deleteProperty(
      Reflect.get(globalThis, '__generaltranslation'),
      'i18n'
    );
    internalInitializeGTSRA({
      defaultLocale: 'en',
      locales: ['en', 'de', 'fr'],
      cacheUrl: null,
      runtimeUrl: null,
      cacheExpiryTime: null,
    });
  }

  const render = (node: ReactNode) =>
    act(async () => {
      renderer.browser = true;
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
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('preserves form state when a root and route switch to French and back', async () => {
    vi.stubEnv('_GENERALTRANSLATION_EXPLICIT_SEGMENTS', 'true');
    const english = { locale: 'en', translations: {} };
    const page = (seed: SegmentSeed) => (
      <GTProvider locale={seed.locale} translations={{ [seed.locale]: {} }}>
        <GTSegment locale={seed.locale} translations={{}}>
          <Client_TranslationsSeed seed={arrived(seed)}>
            <input />
            <Save />
          </Client_TranslationsSeed>
        </GTSegment>
      </GTProvider>
    );

    await render(page(english));
    expect(shown()).toEqual(['Save']);
    const input = container.querySelector('input')!;
    input.value = 'unfinished';
    await render(page(french));
    expect(shown()).toEqual(['Enregistrer']);
    expect(container.querySelector('input')).toBe(input);
    await render(page(english));
    expect(shown()).toEqual(['Save']);
    expect(container.querySelector('input')).toBe(input);
    expect(input.value).toBe('unfinished');
  });

  it.each([
    ['true', 'Sauvegarder'],
    ['false', 'Enregistrer'],
  ])(
    'respects catalog precedence with explicit segments %s',
    (explicit, outer) => {
      vi.stubEnv('_GENERALTRANSLATION_EXPLICIT_SEGMENTS', explicit);
      const manual = { [SAVE]: 'Sauvegarder' };
      container.innerHTML = renderOnServer(
        <GTProvider locale='fr' translations={{ fr: {} }}>
          <GTSegment locale='fr' translations={manual}>
            <Client_TranslationsSeed seed={arrived(french)}>
              <Save />
            </Client_TranslationsSeed>
          </GTSegment>
          <Client_TranslationsSeed seed={arrived(french)}>
            <GTSegment locale='fr' translations={manual}>
              <Save />
            </GTSegment>
            <Save />
          </Client_TranslationsSeed>
        </GTProvider>
      );
      expect(shown()).toEqual([outer, 'Sauvegarder', 'Enregistrer']);
    }
  );

  it('below a provider, gives its translations to the client components inside it, and none to a sibling outside it', async () => {
    container.innerHTML = renderOnServer(
      <GTProvider locale='fr' translations={{ fr: {} }}>
        <Client_TranslationsSeed seed={arrived(french)}>
          <Save />
        </Client_TranslationsSeed>
        <Save />
      </GTProvider>
    );

    expect(shown()).toEqual(['Enregistrer', 'Save']);
  });

  it('above every provider, waits for nothing, and the provider below renders with its translations', async () => {
    const seed = deferred();

    await render(
      <Client_TranslationsSeed seed={seed.promise}>
        <b data-shell='' />
        <Suspense fallback={<i data-waiting='' />}>
          <SeededGTProvider locale='fr' translations={{ fr: {} }}>
            <Save />
          </SeededGTProvider>
        </Suspense>
      </Client_TranslationsSeed>
    );
    expect(container.querySelector('[data-shell]')).not.toBeNull();
    expect(container.querySelector('[data-waiting]')).not.toBeNull();

    await act(async () => seed.resolve(french));
    expect(shown()).toEqual(['Enregistrer']);
  });

  it('reaches a provider nested below it inside the root provider, which renders and hydrates translated', async () => {
    const page = (seed: Promise<SegmentSeed>) => (
      <GTProvider locale='fr' translations={{ fr: {} }}>
        <Client_TranslationsSeed seed={seed}>
          <SeededGTProvider locale='fr' translations={{ fr: {} }}>
            <Suspense fallback={<i />}>
              <Save />
            </Suspense>
          </SeededGTProvider>
        </Client_TranslationsSeed>
      </GTProvider>
    );
    container.innerHTML = renderOnServer(page(arrived(french)));
    expect(shown()).toEqual(['Enregistrer']);

    initialize();
    renderer.browser = true;
    const onRecoverableError = vi.fn();
    await act(async () => {
      root = hydrateRoot(container, page(Promise.resolve(french)), {
        onRecoverableError,
      });
    });

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(shown()).toEqual(['Enregistrer']);
  });

  it('gives its translations to an element made inside it that a host above it renders after mount', async () => {
    let showInHost!: (element: ReactNode) => void;
    let showToast!: () => void;
    function Host({ children }: { children: ReactNode }) {
      const [shownInHost, setShownInHost] = useState<ReactNode>(null);
      showInHost = setShownInHost;
      return (
        <>
          {children}
          {shownInHost}
        </>
      );
    }
    function Toaster() {
      showToast = () => showInHost(<Save />);
      return null;
    }

    await render(
      <GTProvider locale='fr' translations={{ fr: {} }}>
        <Host>
          <Client_TranslationsSeed seed={arrived(french)}>
            <Toaster />
          </Client_TranslationsSeed>
        </Host>
      </GTProvider>
    );
    await act(async () => showToast());

    expect(shown()).toEqual(['Enregistrer']);
  });

  it('adds nothing from a seed of another locale than the provider renders', async () => {
    container.innerHTML = renderOnServer(
      <GTProvider locale='fr' translations={{ fr: {} }}>
        <Client_TranslationsSeed
          seed={arrived({
            locale: 'de',
            translations: { [SAVE]: 'Speichern' },
          })}
        >
          <Save />
          <SeededGTProvider locale='fr' translations={{ fr: {} }}>
            <Save />
          </SeededGTProvider>
        </Client_TranslationsSeed>
      </GTProvider>
    );

    expect(shown()).toEqual(['Save', 'Save']);
  });

  it('gives its translations to the /compat GTProvider below it', () => {
    container.innerHTML = renderOnServer(
      <Client_TranslationsSeed seed={arrived(french)}>
        <CompatGTProvider
          locale='fr'
          translations={{ fr: {} }}
          dictionaries={{}}
        >
          <Save />
        </CompatGTProvider>
      </Client_TranslationsSeed>
    );

    expect(shown()).toEqual(['Enregistrer']);
  });

  it('renders supplied translations without React.use when there are no page seeds', async () => {
    vi.resetModules();
    vi.doMock('../use', () => ({ use: undefined }));
    try {
      const { GTProvider: Provider } =
        await import('../../provider/SeededGTProvider');
      const { GTProvider: Compat } =
        await import('../../compat/SeededGTProvider');
      const translations = { fr: french.translations };
      container.innerHTML = renderOnServer(
        <>
          <Provider locale='fr' translations={translations}>
            <Save />
          </Provider>
          <Compat locale='fr' translations={translations} dictionaries={{}}>
            <Save />
          </Compat>
        </>
      );

      expect(shown()).toEqual(['Enregistrer', 'Enregistrer']);
    } finally {
      vi.doUnmock('../use');
      vi.resetModules();
    }
  });

  it('lets a provider given no translations, which loads its own, wait for no seed', async () => {
    function Probe() {
      return <output>{String(useSegmentSeeds('fr', undefined))}</output>;
    }

    await render(
      <Client_TranslationsSeed seed={new Promise(() => {})}>
        <Probe />
      </Client_TranslationsSeed>
    );

    expect(shown()).toEqual(['undefined']);
  });

  it('hands its seed to a provider that another copy of the module renders, as the ESM and CommonJS builds are', async () => {
    vi.resetModules();
    const copy = await import('../client-seed-boundary');
    function Probe() {
      const seeded = copy.useSegmentSeeds<{ fr: SegmentSeed['translations'] }>(
        'fr',
        { fr: {} }
      );
      const translated = seeded.fr[SAVE];
      return (
        <output>{typeof translated === 'string' ? translated : null}</output>
      );
    }

    await render(
      <Client_TranslationsSeed seed={arrived(french)}>
        <Probe />
      </Client_TranslationsSeed>
    );

    expect(shown()).toEqual(['Enregistrer']);
  });
});
