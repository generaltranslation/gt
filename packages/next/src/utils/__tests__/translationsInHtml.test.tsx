// @vitest-environment jsdom
import React, { act, Suspense } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { prerender } from 'react-dom/static.edge';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TranslationsInHtml } from '../translationsInHtml';

const {
  mockGetLoadedTranslations,
  mockLoadTranslations,
  mockPathname,
  mockSearchParams,
} = vi.hoisted(() => ({
  mockGetLoadedTranslations: vi.fn(),
  mockLoadTranslations: vi.fn(),
  mockPathname: vi.fn(),
  mockSearchParams: vi.fn(),
}));

vi.mock('gt-i18n/internal', () => ({
  getI18nConfig: () => ({
    requiresTranslation: ({ locale }: { locale: string }) => locale !== 'en',
  }),
}));

vi.mock('@generaltranslation/react-core/pure', () => ({
  getReactI18nCache: () => ({
    getLoadedTranslations: mockGetLoadedTranslations,
    loadTranslations: mockLoadTranslations,
  }),
}));

vi.mock('next/navigation', () => ({
  usePathname: mockPathname,
  useSearchParams: mockSearchParams,
}));

const owner = {};
const french = { a1: 'Bonjour', b2: { c: 'Salut', i: 1, t: 'p' } };
const roots: Root[] = [];

async function load() {
  return import('../translationsInHtml');
}

function writeBlock(locale: string, translations: unknown) {
  const script = document.createElement('script');
  script.type = 'application/json';
  script.setAttribute('data-gt-translations', locale);
  script.textContent = JSON.stringify(translations);
  document.head.append(script);
}

/** Renders useTranslationsInHtml() in a browser root and returns each render's result. */
async function renderInBrowser(locale: string, renders = 1) {
  const { useTranslationsInHtml } = await load();
  const results: unknown[] = [];
  function Probe() {
    results.push(useTranslationsInHtml(locale, owner));
    return null;
  }
  const root = createRoot(document.createElement('div'));
  roots.push(root);
  for (let i = 0; i < renders; i++) {
    await act(async () => root.render(<Probe key='probe' />));
  }
  return results;
}

describe('translationsInHtml', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    document.head.innerHTML = '';
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(async () => {
    for (const root of roots.splice(0)) await act(async () => root.unmount());
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    globalThis.IS_REACT_ACT_ENVIRONMENT = false;
  });

  it.each(['</script><script>alert(1)</script>', '<!--', 'a\u2028b\u2029c&d>'])(
    'serializes %j so an HTML parser keeps it in the script and JSON.parse restores it',
    async (text) => {
      const { serializeForHtml } = await load();
      const serialized = serializeForHtml({ text });

      expect(serialized).not.toMatch(/[<>&\u2028\u2029]/);
      const parsed = new DOMParser().parseFromString(
        `<script type="application/json">${serialized}</script><p>after</p>`,
        'text/html'
      );
      expect(JSON.parse(parsed.querySelector('script')!.textContent!)).toEqual({
        text,
      });
      expect(parsed.querySelector('p')!.textContent).toBe('after');
    }
  );

  describe('in a browser', () => {
    it.each([
      {
        name: "reads the locale's data block",
        blocks: { fr: french, zh: { a1: '你好' } },
        locale: 'fr',
        expected: { translations: { fr: french } },
      },
      {
        name: 'needs no data block for a locale without translations',
        blocks: { fr: french },
        locale: 'en',
        expected: { translations: { en: {} } },
      },
      {
        name: 'returns undefined when the document lacks the locale',
        blocks: { zh: { a1: '你好' } },
        locale: 'fr',
        expected: undefined,
      },
    ])('$name', async ({ blocks, locale, expected }) => {
      for (const [blockLocale, translations] of Object.entries(blocks)) {
        writeBlock(blockLocale, translations);
      }
      const [first, second] = await renderInBrowser(locale, 2);

      expect(first).toEqual(expected);
      // The same object on every render, so the provider's effects do not run again.
      expect(second).toBe(first);
      const { hasTranslationsInHtml } = await load();
      expect(hasTranslationsInHtml(locale)).toBe(expected !== undefined);
    });

    it("hydrates the server's data block without replacing its text", async () => {
      const { TranslationsScript } = await load();
      const json = JSON.stringify(french);
      const container = document.createElement('div');
      container.innerHTML = renderToStaticMarkup(
        <TranslationsScript locale='fr' json={json} />
      );
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});

      await act(async () => {
        roots.push(
          hydrateRoot(
            container,
            <TranslationsScript locale='fr' json={undefined} />
          )
        );
      });

      expect(container.querySelector('script')!.textContent).toBe(json);
      expect(error).not.toHaveBeenCalled();
    });

    it('keeps translations it read after their data block unmounts', async () => {
      writeBlock('fr', french);
      await renderInBrowser('fr');

      // A soft navigation can unmount the provider and its data block.
      document.head.innerHTML = '';
      const { hasTranslationsInHtml } = await load();
      expect(hasTranslationsInHtml('fr')).toBe(true);
      expect(hasTranslationsInHtml('zh')).toBe(false);
    });

    describe('LoadDocument', () => {
      const assign = vi.fn();
      const reload = vi.fn();
      let lastContainer: HTMLElement | undefined;

      /** Renders the provider the way the client boundaries do, at `target`, from a page at `current`. */
      async function renderProvider({
        locale = 'fr',
        target = '/zh/streamed?from=fr',
        current = '/fr/streamed',
        documentURL = current,
        navigationType = 'navigate',
        historyState = null as unknown,
        renders = 1,
      }) {
        vi.stubEnv('_GENERALTRANSLATION_BASE_PATH', '/docs');
        const [pathname, search = ''] = target.split('?');
        mockPathname.mockReturnValue(pathname);
        mockSearchParams.mockReturnValue(new URLSearchParams(search));
        const [currentPath, currentSearch = ''] = `/docs${current}`.split('?');
        vi.stubGlobal('location', {
          href: `http://localhost/docs${current}`,
          pathname: currentPath,
          search: currentSearch && `?${currentSearch}`,
          assign,
          reload,
        });
        vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
          {
            name: `http://localhost/docs${documentURL}`,
            type: navigationType,
          } as unknown as PerformanceEntry,
        ]);
        history.replaceState(historyState, '');
        const { useTranslationsInHtml, LoadDocument } = await load();
        const render = ({ translations }: TranslationsInHtml) =>
          `rendered ${JSON.stringify(translations[locale])}`;
        function Provider() {
          const inHtml = useTranslationsInHtml(locale, owner);
          if (inHtml === undefined) {
            return <LoadDocument locale={locale}>{render}</LoadDocument>;
          }
          return render(inHtml);
        }
        const container = document.createElement('div');
        const root = createRoot(container);
        roots.push(root);
        for (let i = 0; i < renders; i++) {
          await act(async () =>
            root.render(
              <Suspense fallback='previous page'>
                <Provider key={i} />
              </Suspense>
            )
          );
        }
        lastContainer = container;
        return container.textContent;
      }

      beforeEach(() => {
        assign.mockReset();
        reload.mockReset();
        vi.spyOn(console, 'warn').mockImplementation(() => {});
      });

      it.each([
        {
          name: 'loads the URL being navigated to as a new document once',
          options: { renders: 2 },
          expected: { assign: ['/docs/zh/streamed?from=fr'], reloads: 0 },
        },
        {
          name: 'loads it after the user reloaded the page being left',
          options: { navigationType: 'reload' },
          expected: { assign: ['/docs/zh/streamed?from=fr'], reloads: 0 },
        },
        {
          name: 'loads it when a provider without a data block mounts after a soft navigation',
          blocks: false,
          options: { current: '/fr/blog' },
          expected: { assign: ['/docs/zh/streamed?from=fr'], reloads: 0 },
        },
        {
          name: 'reloads when the URL does not change, however its query is encoded',
          options: {
            current: '/zh/streamed/?from=f%72',
            documentURL: '/fr',
          },
          expected: { assign: [], reloads: 1 },
        },
      ])(
        '$name, keeping the previous page on screen',
        async ({ options, blocks = true, expected }) => {
          if (blocks) writeBlock('en', {});

          expect(await renderProvider(options)).toBe('previous page');

          expect(assign.mock.calls.flat()).toEqual(expected.assign);
          expect(reload).toHaveBeenCalledTimes(expected.reloads);
          expect(
            (history.state as Record<string, unknown> | null)?.[
              '__generaltranslationReloadedFor'
            ]
          ).toEqual(
            expected.reloads
              ? { href: '/docs/zh/streamed?from=fr', locale: 'fr' }
              : undefined
          );
        }
      );

      it.each([
        {
          name: 'whose provider was not server rendered',
          blocks: false,
          options: {},
        },
        {
          name: 'that it already reloaded for these translations',
          blocks: true,
          options: {
            historyState: {
              __generaltranslationReloadedFor: {
                href: '/docs/zh/streamed?from=fr',
                locale: 'fr',
              },
            },
          },
        },
      ])(
        'renders source text, with a warning, on the URL of a document $name',
        async ({ blocks, options }) => {
          if (blocks) writeBlock('en', {});

          expect(
            await renderProvider({
              current: '/zh/streamed?from=fr',
              ...options,
            })
          ).toBe('rendered {}');

          expect(assign).not.toHaveBeenCalled();
          expect(reload).not.toHaveBeenCalled();
          expect(console.warn).toHaveBeenCalledTimes(1);
          // The marker applies to the reloaded document only.
          expect(history.state ?? {}).not.toHaveProperty(
            '__generaltranslationReloadedFor'
          );
        }
      );

      it('reloads again for another locale after a reload brought the first one', async () => {
        writeBlock('fr', french);

        expect(
          await renderProvider({
            locale: 'zh',
            current: '/zh/streamed?from=fr',
            historyState: {
              __generaltranslationReloadedFor: {
                href: '/docs/zh/streamed?from=fr',
                locale: 'fr',
              },
            },
          })
        ).toBe('previous page');

        expect(reload).toHaveBeenCalledTimes(1);
        expect(console.warn).not.toHaveBeenCalled();
      });

      it.each([
        {
          name: 'reads a data block that arrives while the HTML streams',
          arrive: () => writeBlock('fr', french),
          expected: { text: `rendered ${JSON.stringify(french)}`, assigns: 0 },
        },
        {
          name: 'loads a new document when the HTML ends without it',
          arrive: () => document.dispatchEvent(new Event('DOMContentLoaded')),
          expected: { text: 'previous page', assigns: 1 },
        },
      ])('$name', async ({ arrive, expected }) => {
        writeBlock('en', {});
        const readyState = vi
          .spyOn(document, 'readyState', 'get')
          .mockReturnValue('loading');

        expect(await renderProvider({})).toBe('previous page');
        expect(assign).not.toHaveBeenCalled();

        readyState.mockReturnValue('interactive');
        await act(async () => {
          arrive();
          await new Promise((resolve) => setTimeout(resolve, 0));
        });

        expect(lastContainer!.textContent).toBe(expected.text);
        expect(assign).toHaveBeenCalledTimes(expected.assigns);
      });

      it.each([
        {
          name: 'the page is restored from the back/forward cache',
          event: () =>
            Object.assign(new Event('pageshow'), { persisted: true }),
        },
        {
          name: 'a canceled navigation is tried again',
          event: () => new Event('pointerdown'),
        },
        {
          name: 'a canceled navigation is tried again from the keyboard',
          event: () => new Event('keydown'),
        },
      ])('can load the document again after $name', async ({ event }) => {
        writeBlock('en', {});
        await renderProvider({ renders: 2 });
        // Renders without new input belong to the same attempt.
        await renderProvider({});
        expect(assign).toHaveBeenCalledTimes(1);

        window.dispatchEvent(event());
        await renderProvider({});

        expect(assign).toHaveBeenCalledTimes(2);
      });
    });
  });

  describe('in a server render', () => {
    beforeEach(() => vi.stubGlobal('window', undefined));

    async function prerenderProbe(locale: string) {
      const { useTranslationsInHtml } = await load();
      let result: unknown;
      function Probe(props: object) {
        result = useTranslationsInHtml(locale, props);
        return null;
      }
      const { prelude } = await prerender(<Probe />);
      await new Response(prelude).text();
      return result;
    }

    it.each([
      {
        name: 'serializes the loaded translations',
        loaded: french,
        locale: 'fr',
        expected: french,
      },
      {
        name: 'serializes no translations for a locale without them',
        loaded: undefined,
        locale: 'en',
        expected: {},
      },
    ])('$name', async ({ loaded, locale, expected }) => {
      mockGetLoadedTranslations.mockReturnValue(loaded);

      expect(await prerenderProbe(locale)).toEqual({
        translations: { [locale]: expected },
        json: JSON.stringify(expected),
      });
      expect(mockLoadTranslations).not.toHaveBeenCalled();
    });

    it('loads translations the cache does not keep once per render', async () => {
      // As with Cache Components, which sets the cache expiry to zero.
      mockGetLoadedTranslations.mockReturnValue(undefined);
      mockLoadTranslations.mockResolvedValue(french);

      expect(await prerenderProbe('fr')).toEqual({
        translations: { fr: french },
        json: JSON.stringify(french),
      });
      expect(mockLoadTranslations).toHaveBeenCalledTimes(1);
    });

    it('renders the data block', async () => {
      const { TranslationsScript } = await load();
      expect(
        renderToStaticMarkup(
          <TranslationsScript locale='fr' json={'{"a":"\\u003c"}'} />
        )
      ).toBe(
        '<script type="application/json" data-gt-translations="fr">{"a":"\\u003c"}</script>'
      );
    });
  });
});
