import { defaultCacheUrl } from 'generaltranslation/internal';
import { hashSource } from 'generaltranslation/id';
import { defineComponent, h } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  T,
  createGT,
  initializeGT,
  useGT,
  getGT,
  getTranslationsSnapshot,
  msg,
  getMessages,
  useMessages,
} from '../index';
import {
  installCookieDocument,
  mount,
  renderWithPlugin,
  resetI18nSingletons,
  textContent,
} from './testUtils';

const stringHash = hashSource({ source: 'Hi', dataFormat: 'MESSAGE_TREE' });

type TranslateRequest = {
  source: unknown;
  metadata: { dataFormat: string };
};

describe('gt-vue translation cache', () => {
  afterEach(() => {
    resetI18nSingletons();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('loads translations from the GT CDN without a loader', async () => {
    const fetch = vi.fn(async () => Response.json({ [stringHash]: 'Salut' }));
    vi.stubGlobal('fetch', fetch);
    initializeGT({
      defaultLocale: 'en',
      projectId: 'project-id',
      locales: ['fr'],
    });
    const plugin = createGT({ locale: 'fr' });
    const Root = defineComponent({
      setup() {
        const t = useGT();
        return () => t`Hi`;
      },
    });

    await plugin.loadTranslations('fr');
    const mounted = mount(Root, plugin);

    expect(textContent(mounted.root)).toBe('Salut');
    expect(fetch).toHaveBeenCalledWith(`${defaultCacheUrl}/project-id/fr`);
    mounted.app.unmount();
  });

  it('uses a fresh loader after a module restart, without changing held translations', async () => {
    const config = { defaultLocale: 'en', locales: ['fr', 'de'] };
    initializeGT({
      ...config,
      loadTranslations: async () => ({ [stringHash]: 'first' }),
    });
    const first = createGT({ locale: 'fr' });
    const t = await first.getGT();
    initializeGT({
      ...config,
      loadTranslations: async () => ({ [stringHash]: 'second' }),
    });
    const second = createGT({ locale: 'fr' });
    expect((await second.getMessages())(msg`Hi`)).toBe('second');
    await first.setLocale('de');
    expect((await first.getMessages())(msg`Hi`)).toBe('first');
    expect(t`Hi`).toBe('first');
    await expect(getGT()).rejects.toThrow('plugin is not installed');
  });

  it('hydrates the exact server snapshot even when the browser cache differs', async () => {
    const config = { defaultLocale: 'en', locales: ['fr', 'de'] };
    initializeGT({
      ...config,
      loadTranslations: async () => ({ [stringHash]: 'Salut', rich: 'Monde' }),
    });
    const translations = await getTranslationsSnapshot('fr');
    const Root = defineComponent({
      setup() {
        const t = useGT();
        const m = useMessages();
        return () =>
          h('p', [
            t`Hi`,
            '|',
            m(msg`Hi`),
            '|',
            h(T, { _hash: 'rich' }, { default: () => 'World' }),
          ]);
      },
    });
    const html = await renderWithPlugin(
      Root,
      createGT({ locale: 'fr', translations })
    );
    expect(html).toContain('Salut|Salut|');
    expect(html).toContain('Monde');
    const document = installCookieDocument('generaltranslation.locale=de');
    const loader = vi.fn(async () => ({
      [stringHash]: 'Different',
      rich: 'Different',
    }));
    initializeGT({ ...config, loadTranslations: loader });
    await getTranslationsSnapshot('fr');
    const plugin = createGT({
      locale: 'fr',
      translations: JSON.parse(JSON.stringify(translations)),
    });
    expect(await renderWithPlugin(Root, plugin)).toBe(html);
    expect((await getMessages())(msg`Hi`)).toBe('Salut');
    expect(document.documentElement.lang).toBe('fr');
    expect(loader).toHaveBeenCalledOnce();
    const empty = createGT({ locale: 'fr', translations: {} });
    expect(await renderWithPlugin(Root, empty)).toContain('Hi|Hi|');
    const t = await empty.getGT();
    const m = await empty.getMessages();
    expect([t`Hi`, m(msg`Hi`)]).toEqual(['Hi', 'Hi']);
    await empty.loadTranslations('fr');
    expect((await empty.getMessages())(msg`Hi`)).toBe('Different');
  });

  it('requests missing T and message tree translations in development and rerenders', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const requests: TranslateRequest[] = [];
    const fetch = vi.fn(async (request: Request) => {
      const body = (await request.json()) as { requests: TranslateRequest[] };
      requests.push(...body.requests);
      return Response.json({
        results: body.requests.map(({ metadata }) => ({
          status: 'succeeded',
          translation:
            metadata.dataFormat === 'JSX'
              ? { t: 'b', i: 1, c: 'Bonjour' }
              : 'Salut',
          dataFormat: metadata.dataFormat,
          locale: 'fr',
        })),
      });
    });
    vi.stubGlobal('fetch', fetch);
    initializeGT({
      defaultLocale: 'en',
      locales: ['fr'],
      apiKey: 'api-key',
      projectId: 'project-id',
      runtimeUrl: 'https://runtime.test',
      loadTranslations: async () => ({}),
    });
    const plugin = createGT({ locale: 'fr' });
    await plugin.loadTranslations('fr');
    const Root = defineComponent({
      setup() {
        const t = useGT();
        return () => [
          h(T, null, { default: () => h('b', 'Hello') }),
          '|',
          t`Hi`,
        ];
      },
    });

    const mounted = mount(Root, plugin);
    expect(textContent(mounted.root)).toBe('Hello|Hi');

    await vi.waitFor(() =>
      expect(textContent(mounted.root)).toBe('Bonjour|Salut')
    );
    expect(fetch).toHaveBeenCalledOnce();
    const request = fetch.mock.calls[0]![0];
    expect(request.url).toBe(
      'https://runtime.test/v2/projects/project-id/translate'
    );
    expect(request.headers.get('authorization')).toBe('Bearer api-key');
    expect(requests.map(({ source }) => source)).toEqual(
      expect.arrayContaining([{ t: 'b', i: 1, c: 'Hello' }, 'Hi'])
    );
    expect(requests.map(({ metadata }) => metadata.dataFormat).sort()).toEqual([
      'JSX',
      'MESSAGE_TREE',
    ]);
    mounted.app.unmount();
  });

  it('renders loaded translations after their cache entry expires', async () => {
    const loadTranslations = vi.fn(async () => ({ [stringHash]: 'Salut' }));
    initializeGT({
      defaultLocale: 'en',
      cacheExpiryTime: 0,
      locales: ['fr'],
      loadTranslations,
    });
    const plugin = createGT({ locale: 'fr' });
    const Root = defineComponent({
      setup() {
        const t = useGT();
        return () => t`Hi`;
      },
    });

    await plugin.loadTranslations('fr');

    expect(await renderWithPlugin(Root, plugin)).toBe('Salut');
    expect(loadTranslations).toHaveBeenCalledOnce();
    await plugin.loadTranslations('fr');
    expect(loadTranslations).toHaveBeenCalledTimes(2);
  });

  it('retries a failed development translation request on a later render', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(async (request: Request) => {
        const body = (await request.json()) as {
          requests: TranslateRequest[];
        };
        return Response.json({
          results: body.requests.map(({ metadata }) => ({
            status: 'succeeded',
            translation: 'Salut',
            dataFormat: metadata.dataFormat,
            locale: 'fr',
          })),
        });
      });
    vi.stubGlobal('fetch', fetch);
    initializeGT({
      defaultLocale: 'en',
      locales: ['fr'],
      apiKey: 'api-key',
      projectId: 'project-id',
      runtimeUrl: 'https://runtime.test',
      cacheExpiryTime: 0,
      loadTranslations: async () => ({}),
    });
    const plugin = createGT({ locale: 'fr' });
    await plugin.loadTranslations('fr');
    const Root = defineComponent({
      setup() {
        const t = useGT();
        return () => t`Hi`;
      },
    });

    const mounted = mount(Root, plugin);
    await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce());
    expect(textContent(mounted.root)).toBe('Hi');

    await plugin.setLocale('fr');
    await vi.waitFor(() => expect(textContent(mounted.root)).toBe('Salut'));
    expect((await plugin.getMessages())(msg`Hi`)).toBe('Salut');
    expect(fetch).toHaveBeenCalledTimes(2);
    mounted.app.unmount();
    warn.mockRestore();
  });
});
