import { describe, expect, it, vi } from 'vitest';
import {
  createGTEdgeHandler,
  defineManifest,
  FetchAssetStore,
  fromAcceptLanguage,
  IMMUTABLE_CACHE_CONTROL,
  MemoryAssetStore,
  NO_STORE_CACHE_CONTROL,
  PRIVATE_DOCUMENT_CACHE_CONTROL,
  SWITCH_CACHE_CONTROL,
  WebCacheAdapter,
} from '../../index.js';

function createFixture(enableI18nCookieName: string | null = 'gt_enable_i18n') {
  const manifest = defineManifest({
    defaultLocale: 'en',
    locales: ['en', 'es', 'fr'],
    enableI18nCookieName,
    documents: {
      en: '/index.html',
      es: '/_gt/docs/es/index.html',
    },
    chunks: {
      '/assets/app.js': {
        id: 'app',
        slots: 2,
        locales: {
          en: { hash: 'en111111', headerFile: '/_gt/headers/en/app.json' },
          es: { hash: 'es222222', headerFile: '/_gt/headers/es/app.json' },
        },
      },
      '/assets/my chunk.js': {
        id: 'spaced',
        slots: 1,
        locales: {
          en: { hash: 'sp111111', headerFile: '/_gt/headers/en/spaced.json' },
          es: { hash: 'sp222222', headerFile: '/_gt/headers/es/spaced.json' },
        },
      },
    },
    publicAssets: ['/assets/logo.svg', '/assets/raw%20key.svg'],
  });

  const store = new MemoryAssetStore({
    '/index.html': '<!doctype html><html lang="en">EN</html>',
    '/_gt/docs/es/index.html': '<!doctype html><html lang="es">ES</html>',
    '/assets/app.js':
      'import { helper } from "./vendor.js";\nconst __gt=__gtM("app",["Hello","World"]);\nexport default [helper, __gt];',
    '/assets/vendor.js': 'export const helper = "ok";',
    '/assets/logo.svg': {
      body: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
      etag: '"logo-v1"',
    },
    '/assets/secret.txt': 'internal-only',
    '/assets/my chunk.js': 'const __gt=["Hi"];\nexport const x=__gt[0];',
    '/_gt/headers/en/app.json': '["Hello","World"]',
    '/_gt/headers/es/app.json': '["Hola","Mundo"]',
    '/_gt/headers/en/spaced.json': '["Hi"]',
    '/_gt/headers/es/spaced.json': '["Hola"]',
    '/_gt/headers/manifest.json': JSON.stringify(manifest),
  });

  return { manifest, store };
}

function createFakeWebCache() {
  const map = new Map<string, Response>();
  const cache = {
    async match(request: Request | string) {
      const key = typeof request === 'string' ? request : request.url;
      return map.get(key)?.clone();
    },
    async put(request: Request | string, response: Response) {
      const key = typeof request === 'string' ? request : request.url;
      map.set(key, response.clone());
    },
  };
  return { map, adapter: new WebCacheAdapter(cache) };
}

describe('createGTEdgeHandler', () => {
  it('blocks direct requests to headersPrefix including traversal variants', async () => {
    const { manifest, store } = createFixture();
    const handler = createGTEdgeHandler({ manifest, store });

    for (const url of [
      'https://example.com/_gt/headers/manifest.json',
      'https://example.com/_gt/headers/es/app.json',
      'https://example.com/_gt/%68eaders/manifest.json',
    ]) {
      const res = await handler.handle(new Request(url));
      expect(res?.status).toBe(404);
      expect(res?.headers.get('cache-control')).toBe(NO_STORE_CACHE_CONTROL);
    }
  });

  it('does not allow spoofed internal headers to bypass headersPrefix protection', async () => {
    const { manifest, store } = createFixture();
    const handler = createGTEdgeHandler({ manifest, store });
    const res = await handler.handle(
      new Request('https://example.com/_gt/headers/manifest.json', {
        headers: { 'x-gt-edge-internal': '1' },
      })
    );
    expect(res?.status).toBe(404);
    expect(res?.headers.get('cache-control')).toBe(NO_STORE_CACHE_CONTROL);
  });

  it('splices localized JS chunks, supports ETag 304, HEAD, stale redirects, and caching', async () => {
    const { manifest, store } = createFixture();
    const getSpy = vi.spyOn(store, 'get');
    const { map, adapter } = createFakeWebCache();
    const waitUntilPromises: Promise<unknown>[] = [];
    const handler = createGTEdgeHandler({ manifest, store, cache: adapter });

    const first = await handler.handle(
      new Request('https://example.com/_gt/es/es222222/assets/app.js'),
      { waitUntil: (p) => waitUntilPromises.push(p) }
    );
    expect(first?.status).toBe(200);
    expect(first?.headers.get('content-type')).toContain(
      'application/javascript'
    );
    expect(first?.headers.get('cache-control')).toBe(IMMUTABLE_CACHE_CONTROL);
    expect(await first?.text()).toBe(
      'import { helper } from "./vendor.js";\nconst __gt=__gtM("app",["Hola","Mundo"]);\nexport default [helper, __gt];'
    );
    await Promise.all(waitUntilPromises);
    expect(map.size).toBe(1);

    const callsAfterFirst = getSpy.mock.calls.length;
    const second = await handler.handle(
      new Request('https://example.com/_gt/es/es222222/assets/app.js')
    );
    expect(second?.status).toBe(200);
    expect(getSpy.mock.calls.length).toBe(callsAfterFirst);

    const etag = first!.headers.get('etag')!;
    const notMod = await handler.handle(
      new Request('https://example.com/_gt/es/es222222/assets/app.js', {
        headers: { 'if-none-match': `W/${etag}` },
      })
    );
    expect(notMod?.status).toBe(304);

    const head = await handler.handle(
      new Request('https://example.com/_gt/es/sp222222/assets/my%20chunk.js', {
        method: 'HEAD',
      })
    );
    expect(head?.status).toBe(200);
    expect(await head?.text()).toBe('');

    const stale = await handler.handle(
      new Request('https://example.com/_gt/es/old99999/assets/my%20chunk.js')
    );
    expect(stale?.status).toBe(302);
    expect(stale?.headers.get('location')).toBe(
      '/_gt/es/sp222222/assets/my%20chunk.js'
    );

    const badMethod = await handler.handle(
      new Request('https://example.com/_gt/es/es222222/assets/app.js', {
        method: 'POST',
      })
    );
    expect(badMethod?.status).toBe(405);
    expect(badMethod?.headers.get('allow')).toBe('GET, HEAD');

    const publicSvg = await handler.handle(
      new Request('https://example.com/_gt/es/es222222/assets/logo.svg')
    );
    expect(publicSvg?.status).toBe(302);
    expect(publicSvg?.headers.get('location')).toBe('/assets/logo.svg');
    expect(publicSvg?.headers.get('cache-control')).toBe(SWITCH_CACHE_CONTROL);

    const querySvg = await handler.handle(
      new Request('https://example.com/_gt/es/es222222/assets/logo.svg?v=2')
    );
    expect(querySvg?.status).toBe(302);
    expect(querySvg?.headers.get('location')).toBe('/assets/logo.svg?v=2');

    const rawPercentSvg = await handler.handle(
      new Request('https://example.com/_gt/es/es222222/assets/raw%20key.svg')
    );
    expect(rawPercentSvg?.status).toBe(302);
    expect(rawPercentSvg?.headers.get('location')).toBe(
      '/assets/raw%2520key.svg'
    );

    const unlistedFile = await handler.handle(
      new Request('https://example.com/_gt/es/es222222/assets/vendor.js')
    );
    expect(unlistedFile?.status).toBe(404);

    const secretFile = await handler.handle(
      new Request('https://example.com/_gt/es/es222222/assets/secret.txt')
    );
    expect(secretFile?.status).toBe(404);

    const blockedNestedHeader = await handler.handle(
      new Request(
        'https://example.com/_gt/es/es222222/_gt/headers/manifest.json'
      )
    );
    expect(blockedNestedHeader?.status).toBe(404);
  });

  it('serves /_gt/switch payloads with revalidating cache control, default fallback, ETag 304, and validation', async () => {
    const { manifest, store } = createFixture();
    const handler = createGTEdgeHandler({ manifest, store });

    const res = await handler.handle(
      new Request('https://example.com/_gt/switch?locale=es&chunks=app,spaced')
    );
    expect(res?.status).toBe(200);
    expect(res?.headers.get('cache-control')).toBe(SWITCH_CACHE_CONTROL);
    expect(await res?.json()).toEqual({
      chunks: { app: ['Hola', 'Mundo'], spaced: ['Hola'] },
    });

    const fallback = await handler.handle(
      new Request('https://example.com/_gt/switch?locale=fr&chunks=app')
    );
    expect(fallback?.status).toBe(200);
    expect(await fallback?.json()).toEqual({
      chunks: { app: ['Hello', 'World'] },
    });

    const etag = res!.headers.get('etag')!;
    const notMod = await handler.handle(
      new Request(
        'https://example.com/_gt/switch?locale=es&chunks=app,spaced',
        {
          headers: { 'if-none-match': etag },
        }
      )
    );
    expect(notMod?.status).toBe(304);
    expect(notMod?.headers.get('cache-control')).toBe(SWITCH_CACHE_CONTROL);

    const invalid = await handler.handle(
      new Request('https://example.com/_gt/switch?locale=de&chunks=app')
    );
    expect(invalid?.status).toBe(400);

    const missing = await handler.handle(
      new Request('https://example.com/_gt/switch?locale=es&chunks=unknown')
    );
    expect(missing?.status).toBe(404);
  });

  it('serves localized SPA documents with proper Vary and i18n-disabled handling', async () => {
    const { manifest, store } = createFixture('gt_enable_i18n');
    const handler = createGTEdgeHandler({
      manifest,
      store,
      resolveLocale: fromAcceptLanguage,
    });

    const esDoc = await handler.handle(
      new Request('https://example.com/pricing', {
        headers: { accept: 'text/html', 'accept-language': 'es-MX,es;q=0.9' },
      })
    );
    expect(esDoc?.status).toBe(200);
    expect(await esDoc?.text()).toContain('lang="es"');
    expect(esDoc?.headers.get('vary')).toBe('Accept-Language, Cookie');

    const disabledDoc = await handler.handle(
      new Request('https://example.com/pricing', {
        headers: {
          accept: 'text/html',
          'accept-language': 'es',
          cookie: 'gt_enable_i18n=false',
        },
      })
    );
    expect(disabledDoc?.status).toBe(200);
    expect(await disabledDoc?.text()).toContain('lang="en"');
    expect(disabledDoc?.headers.get('cache-control')).toBe(
      PRIVATE_DOCUMENT_CACHE_CONTROL
    );
    expect(disabledDoc?.headers.get('vary')).toBe('Cookie');

    const withoutDisableCookie = createFixture(null);
    const handlerNoCookie = createGTEdgeHandler({
      manifest: withoutDisableCookie.manifest,
      store: withoutDisableCookie.store,
      resolveLocale: fromAcceptLanguage,
    });
    const cleanVary = await handlerNoCookie.handle(
      new Request('https://example.com/', {
        headers: { accept: 'text/html', 'accept-language': 'es' },
      })
    );
    expect(cleanVary?.headers.get('vary')).toBe('Accept-Language');

    const apiReq = await handler.handle(
      new Request('https://example.com/api/items', {
        headers: { accept: 'application/json' },
      })
    );
    expect(apiReq).toBeNull();
  });

  it('honors weak ETag revalidation and If-None-Match: * for existing documents', async () => {
    const manifest = defineManifest({
      defaultLocale: 'en',
      locales: ['en', 'es'],
      documents: { en: '/index.html', es: '/_gt/docs/es/index.html' },
      chunks: {},
    });
    const store = new MemoryAssetStore({
      '/index.html': {
        body: '<html lang="en">EN</html>',
        etag: 'W/"doc-en-1"',
      },
      '/_gt/docs/es/index.html': '<html lang="es">ES</html>',
    });
    const handler = createGTEdgeHandler({ manifest, store });

    const first = await handler.handle(
      new Request('https://example.com/', {
        headers: { accept: 'text/html' },
      })
    );
    expect(first?.status).toBe(200);
    expect(first?.headers.get('etag')).toBe('W/"doc-en-1"');

    const weakMatch = await handler.handle(
      new Request('https://example.com/', {
        headers: { accept: 'text/html', 'if-none-match': 'W/"doc-en-1"' },
      })
    );
    expect(weakMatch?.status).toBe(304);
    expect(weakMatch?.headers.get('etag')).toBe('W/"doc-en-1"');

    const strongToWeakMatch = await handler.handle(
      new Request('https://example.com/', {
        headers: { accept: 'text/html', 'if-none-match': '"doc-en-1"' },
      })
    );
    expect(strongToWeakMatch?.status).toBe(304);

    const wildcardUntagged = await handler.handle(
      new Request('https://example.com/', {
        headers: {
          accept: 'text/html',
          'accept-language': 'es',
          'if-none-match': '*',
        },
      })
    );
    expect(wildcardUntagged?.status).toBe(304);
    expect(wildcardUntagged?.headers.get('etag')).toBeNull();
  });

  it('MemoryAssetStore replays ReadableStream bodies across HEAD and multiple GET reads', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode('<html lang="en">OK</html>')
        );
        controller.close();
      },
    });
    const manifest = defineManifest({
      defaultLocale: 'en',
      locales: ['en'],
      documents: { en: '/index.html' },
      chunks: {},
    });
    const store = new MemoryAssetStore({
      '/index.html': { body: stream, contentType: 'text/html; charset=utf-8' },
    });
    const handler = createGTEdgeHandler({ manifest, store });

    const head = await handler.handle(
      new Request('https://example.com/', {
        method: 'HEAD',
        headers: { accept: 'text/html' },
      })
    );
    expect(head?.status).toBe(200);

    const [first, second] = await Promise.all([
      handler.handle(
        new Request('https://example.com/', {
          headers: { accept: 'text/html' },
        })
      ),
      handler.handle(
        new Request('https://example.com/', {
          headers: { accept: 'text/html' },
        })
      ),
    ]);
    expect(await first?.text()).toBe('<html lang="en">OK</html>');
    expect(await second?.text()).toBe('<html lang="en">OK</html>');
  });

  it('FetchAssetStore pins trusted origin, rejects unpinned function fetchers, and uses synthetic origin for bindings', async () => {
    expect(() => new FetchAssetStore(async () => new Response('ok'))).toThrow();
    expect(
      () =>
        new FetchAssetStore(async () => new Response('ok'), {
          origin: 'https://assets.example.com/nested',
        })
    ).toThrow();

    const calls: string[] = [];
    const store = new FetchAssetStore(
      async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        calls.push(url);
        if (url.endsWith('/ok%20file.js')) return new Response('ok');
        if (url.endsWith('/err.js'))
          return new Response('boom', { status: 500 });
        return new Response('nope', { status: 404 });
      },
      { origin: 'https://trusted-assets.example.com///' }
    );

    const ok = await store.get(
      '/ok file.js',
      new Request('https://evil.example.net/page')
    );
    expect(ok).not.toBeNull();
    expect(calls[0]).toBe('https://trusted-assets.example.com/ok%20file.js');
    expect(await store.get('/missing.js')).toBeNull();
    await expect(store.get('/err.js')).rejects.toThrow('HTTP 500');

    const bindingCalls: string[] = [];
    const bindingStore = new FetchAssetStore({
      async fetch(input) {
        bindingCalls.push(typeof input === 'string' ? input : input.toString());
        return new Response('ok');
      },
    });
    await bindingStore.get(
      '/assets/app.js',
      new Request('https://evil.example.net/page')
    );
    expect(bindingCalls[0]).toBe('https://assets.invalid/assets/app.js');
  });
});
