import { describe, expect, it, vi } from 'vitest';
import { MemoryLruCache, WebCacheAdapter } from '../../caches/caches.js';
import {
  IMMUTABLE_CACHE_CONTROL,
  INTERNAL_FETCH_HEADER,
  STALE_REDIRECT_CACHE_CONTROL,
} from '../../core/constants.js';
import { GTSpliceError } from '../../core/splice.js';
import type {
  GTEdgeHandleContext,
  GTEdgeHandlerOptions,
  GTSpliceManifest,
} from '../../core/types.js';
import { FetchAssetStore } from '../../stores/fetchStore.js';
import { MemoryAssetStore } from '../../stores/memoryStore.js';
import { createGTEdge, createGTEdgeHandler } from '../handler.js';

const ORIGIN = 'https://example.com';
const FILE = '/assets/app-abc123.js';
const FR_HASH = 'frhash01';
const FR_HEADER_FILE = '/_gt-headers/fr/frhash01.json';
const CHUNK_URL = `/_gt/fr/${FR_HASH}${FILE}`;
const CHUNK_SOURCE = 'const __gt=["Hello","Bye"];\nconsole.log(__gt[0]);\n';
const SPLICED_SOURCE =
  'const __gt=["Bonjour","Au revoir"];\nconsole.log(__gt[0]);\n';
const LAYOUT_ID = 'sOWg8xMHycObjcIa';

function createManifest(
  overrides: Partial<GTSpliceManifest> = {}
): GTSpliceManifest {
  return {
    version: 1,
    defaultLocale: 'en',
    locales: ['en', 'fr'],
    chunkPrefix: '/_gt',
    headersPrefix: '/_gt-headers',
    headerDeclaration: 'const __gt=',
    headerLocation: 'first-line',
    routing: 'cookie',
    cookieName: 'gt_locale',
    enableI18nCookieName: null,
    localeHeader: 'x-gt-locale',
    chunks: {
      [FILE]: {
        locales: { fr: { hash: FR_HASH, headerFile: FR_HEADER_FILE } },
      },
    },
    passthroughChunks: [],
    documents: { en: '/index.html', fr: '/_gt-headers/fr/index.html' },
    liveSwitch: null,
    buildId: 'build-1',
    ...overrides,
  };
}

function createLiveManifest(): GTSpliceManifest {
  return createManifest({
    chunks: {
      [FILE]: {
        id: LAYOUT_ID,
        slots: 2,
        locales: {
          en: { hash: 'enhash01', headerFile: '/_gt-headers/en/enhash01.json' },
          fr: { hash: FR_HASH, headerFile: FR_HEADER_FILE },
        },
      },
    },
    liveSwitch: {
      callee: '__gtM',
      slotsPrefix: '/_gt/slots',
      switchPath: '/_gt/switch',
      maxBatch: 100,
      slotsCacheControl: 'public, max-age=300, stale-while-revalidate=86400',
    },
  });
}

function createStore(
  overrides: { chunk?: string; header?: string | null } = {}
): MemoryAssetStore {
  const headers: Record<string, string> = {
    '/_gt-headers/en/enhash01.json': '["Hello","Bye"]\n',
  };
  if (overrides.header !== null) {
    headers[FR_HEADER_FILE] = overrides.header ?? '["Bonjour","Au revoir"]\n';
  }
  return new MemoryAssetStore({
    chunks: { [FILE]: overrides.chunk ?? CHUNK_SOURCE },
    headers,
    documents: {
      '/index.html': '<!doctype html><html lang="en"></html>',
      '/_gt-headers/fr/index.html': '<!doctype html><html lang="fr"></html>',
    },
  });
}

function createHandler(
  options: Partial<GTEdgeHandlerOptions> = {},
  manifest: GTSpliceManifest = createManifest()
) {
  return createGTEdgeHandler({ manifest, store: createStore(), ...options });
}

function request(target: string, init: RequestInit = {}): Request {
  return new Request(`${ORIGIN}${target}`, init);
}

async function handle(
  handler: ReturnType<typeof createGTEdgeHandler>,
  target: string,
  init: RequestInit = {},
  ctx: GTEdgeHandleContext = {}
): Promise<Response | null> {
  return handler.handle(request(target, init), ctx);
}

const ALL_METHODS = [
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'DELETE',
  'PATCH',
  'OPTIONS',
];

describe('createGTEdgeHandler chunk splicing', () => {
  it('splices a localized chunk with immutable headers', async () => {
    const response = await handle(createHandler(), CHUNK_URL);
    expect(response?.status).toBe(200);
    expect(await response?.text()).toBe(SPLICED_SOURCE);
    expect(response?.headers.get('content-type')).toBe(
      'application/javascript; charset=utf-8'
    );
    expect(response?.headers.get('cache-control')).toBe(
      IMMUTABLE_CACHE_CONTROL
    );
    expect(response?.headers.get('cdn-cache-control')).toBe(
      IMMUTABLE_CACHE_CONTROL
    );
    expect(response?.headers.get('etag')).toBe(`"gt-fr-${FR_HASH}"`);
    expect(response?.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response?.headers.get('vary')).toBeNull();
    expect(response?.headers.get('content-encoding')).toBeNull();
  });

  it('splices a chunk streamed one byte at a time', async () => {
    const store = new MemoryAssetStore(
      {
        chunks: { [FILE]: CHUNK_SOURCE },
        headers: { [FR_HEADER_FILE]: '["Bonjour","Au revoir"]' },
      },
      { streamChunkSize: 1 }
    );
    const response = await handle(createHandler({ store }), CHUNK_URL);
    expect(await response?.text()).toBe(SPLICED_SOURCE);
  });

  it('answers HEAD with headers and no body', async () => {
    const response = await handle(createHandler(), CHUNK_URL, {
      method: 'HEAD',
    });
    expect(response?.status).toBe(200);
    expect(response?.body).toBeNull();
    expect(response?.headers.get('etag')).toBe(`"gt-fr-${FR_HASH}"`);
    expect(response?.headers.get('cache-control')).toBe(
      IMMUTABLE_CACHE_CONTROL
    );
  });

  it('createGTEdge is the same handler', async () => {
    const handler = createGTEdge({
      manifest: createManifest(),
      store: createStore(),
    });
    const response = await handle(handler, CHUNK_URL);
    expect(await response?.text()).toBe(SPLICED_SOURCE);
  });

  it('reads the manifest from a provider function', async () => {
    const provider = vi.fn(async () => createManifest());
    const response = await handle(
      createHandler({ manifest: provider }),
      CHUNK_URL
    );
    expect(await response?.text()).toBe(SPLICED_SOURCE);
    expect(provider).toHaveBeenCalled();
  });

  it.each([
    [`"gt-fr-${FR_HASH}"`],
    [`W/"gt-fr-${FR_HASH}"`],
    [`"other", "gt-fr-${FR_HASH}"`],
    ['*'],
  ])(
    'returns 304 for If-None-Match %s without reading the store',
    async (value) => {
      const store = createStore();
      const getChunk = vi.spyOn(store, 'getChunk');
      const getHeader = vi.spyOn(store, 'getHeader');
      const response = await handle(createHandler({ store }), CHUNK_URL, {
        headers: { 'If-None-Match': value },
      });
      expect(response?.status).toBe(304);
      expect(response?.headers.get('etag')).toBe(`"gt-fr-${FR_HASH}"`);
      expect(response?.headers.get('cache-control')).toBe(
        IMMUTABLE_CACHE_CONTROL
      );
      expect(response?.headers.get('cdn-cache-control')).toBe(
        IMMUTABLE_CACHE_CONTROL
      );
      expect(getChunk).not.toHaveBeenCalled();
      expect(getHeader).not.toHaveBeenCalled();
    }
  );

  it('ignores a non-matching If-None-Match', async () => {
    const response = await handle(createHandler(), CHUNK_URL, {
      headers: { 'If-None-Match': '"gt-fr-otherhash"' },
    });
    expect(response?.status).toBe(200);
  });

  it.each(['POST', 'PUT', 'DELETE', 'PATCH'])(
    'returns 405 for %s on a chunk route',
    async (method) => {
      const response = await handle(createHandler(), CHUNK_URL, { method });
      expect(response?.status).toBe(405);
      expect(response?.headers.get('allow')).toBe('GET, HEAD');
    }
  );

  it('redirects a localized source map to the default-locale map', async () => {
    const response = await handle(createHandler(), `${CHUNK_URL}.map`);
    expect(response?.status).toBe(302);
    expect(response?.headers.get('location')).toBe(`${FILE}.map`);
    expect(response?.headers.get('cache-control')).toBe(
      IMMUTABLE_CACHE_CONTROL
    );
  });

  it('reads a chunk from the fallback store when the primary misses', async () => {
    const store = new MemoryAssetStore({
      headers: { [FR_HEADER_FILE]: '["Bonjour","Au revoir"]' },
      fallbackAssets: { [FILE]: CHUNK_SOURCE },
    });
    const response = await handle(createHandler({ store }), CHUNK_URL);
    expect(await response?.text()).toBe(SPLICED_SOURCE);
  });

  it('reads a header from the fallback store when the primary misses', async () => {
    const store = new MemoryAssetStore({
      chunks: { [FILE]: CHUNK_SOURCE },
      fallbackAssets: { [FR_HEADER_FILE]: '["Bonjour","Au revoir"]\n' },
    });
    const response = await handle(createHandler({ store }), CHUNK_URL);
    expect(await response?.text()).toBe(SPLICED_SOURCE);
    expect(response?.headers.get('x-gt-edge')).toBeNull();
  });

  it('returns 404 when the chunk is missing', async () => {
    const store = new MemoryAssetStore({
      headers: { [FR_HEADER_FILE]: '["Bonjour","Au revoir"]' },
    });
    const response = await handle(createHandler({ store }), CHUNK_URL);
    expect(response?.status).toBe(404);
    expect(response?.headers.get('cache-control')).toBe('no-store');
  });

  it('lets onMissingAsset answer for a missing chunk', async () => {
    const store = new MemoryAssetStore({});
    const onMissingAsset = vi.fn(() => new Response('custom', { status: 410 }));
    const response = await handle(
      createHandler({ store, hooks: { onMissingAsset } }),
      CHUNK_URL
    );
    expect(response?.status).toBe(410);
    expect(onMissingAsset).toHaveBeenCalledWith(
      expect.objectContaining({ assetKind: 'chunk', path: FILE, locale: 'fr' })
    );
  });
});

describe('createGTEdgeHandler private headers lockdown', () => {
  const spellings = [
    '/_gt-headers/manifest.json',
    `/_gt-headers/fr/${FR_HASH}.json`,
    '/_gt-headers/fr/index.html',
    '/_gt-headers/',
    '//_gt-headers/manifest.json',
    '/%5Fgt-headers/manifest.json',
    '/%5fgt-headers/manifest.json',
    '/_GT-HEADERS/manifest.json',
    '/_gt-headers%2fmanifest.json',
    '/_gt-headers%2Ffr%2Ffrhash01.json',
  ];

  for (const target of spellings) {
    it.each(ALL_METHODS)(`returns 404 for %s ${target}`, async (method) => {
      const handler = createHandler({ internalSecret: 's3cret' });
      const response = await handle(
        handler,
        target,
        { method },
        {
          rawTarget: target,
        }
      );
      expect(response?.status).toBe(404);
      expect(response?.headers.get('cache-control')).toBe('no-store');
    });
  }

  it('returns 404 even with the internal header when no secret is configured', async () => {
    const response = await handle(
      createHandler(),
      '/_gt-headers/manifest.json',
      {
        headers: { [INTERNAL_FETCH_HEADER]: '' },
      }
    );
    expect(response?.status).toBe(404);
  });

  it('returns 404 for a wrong internal secret', async () => {
    const response = await handle(
      createHandler({ internalSecret: 's3cret' }),
      '/_gt-headers/manifest.json',
      { headers: { [INTERNAL_FETCH_HEADER]: 's3cre' } }
    );
    expect(response?.status).toBe(404);
  });

  it('passes through when the exact internal secret is sent', async () => {
    const response = await handle(
      createHandler({ internalSecret: 's3cret' }),
      '/_gt-headers/manifest.json',
      { headers: { [INTERNAL_FETCH_HEADER]: 's3cret' } }
    );
    expect(response).toBeNull();
  });

  it('locks down a custom headers prefix', async () => {
    const manifest = createManifest({
      headersPrefix: '/private-gt',
      chunks: {
        [FILE]: {
          locales: {
            fr: { hash: FR_HASH, headerFile: '/private-gt/fr/frhash01.json' },
          },
        },
      },
      documents: { en: '/index.html' },
    });
    const response = await handle(
      createHandler({}, manifest),
      '/private-gt/fr/frhash01.json'
    );
    expect(response?.status).toBe(404);
  });

  it('still locks down the default prefix when the manifest fails to load', async () => {
    const onError = vi.fn();
    const handler = createGTEdgeHandler({
      manifest: async () => {
        throw new Error('manifest unavailable');
      },
      store: createStore(),
      hooks: { onError },
    });
    expect((await handle(handler, '/_gt-headers/manifest.json'))?.status).toBe(
      404
    );
    expect((await handle(handler, CHUNK_URL))?.status).toBe(503);
    expect(await handle(handler, '/index.html')).toBeNull();
    expect(onError).toHaveBeenCalled();
  });
});

describe('createGTEdgeHandler raw target validation', () => {
  const traversal = [
    `/_gt/fr/${FR_HASH}/assets/../app-abc123.js`,
    `/_gt/fr/${FR_HASH}/assets/./app-abc123.js`,
    `/_gt/fr/${FR_HASH}/assets/%2e%2e/app-abc123.js`,
    `/_gt/fr/${FR_HASH}/assets/%2E/app-abc123.js`,
    `/_gt/fr/${FR_HASH}/assets%2fapp-abc123.js`,
    `/_gt/fr/${FR_HASH}/assets%5capp-abc123.js`,
    `/_gt/fr/${FR_HASH}/assets\\app-abc123.js`,
    `/_gt/fr/${FR_HASH}/assets/%00app-abc123.js`,
    `/_gt/fr//${FR_HASH}/assets/app-abc123.js`,
    `/_gt//fr/${FR_HASH}/assets/app-abc123.js`,
  ];

  it.each(traversal)('returns 400 for raw target %s', async (rawTarget) => {
    const store = createStore();
    const getChunk = vi.spyOn(store, 'getChunk');
    const response = await handle(
      createHandler({ store }),
      CHUNK_URL,
      {},
      { rawTarget }
    );
    expect(response?.status).toBe(400);
    expect(getChunk).not.toHaveBeenCalled();
  });

  it('passes through an odd raw target outside GT prefixes', async () => {
    const response = await handle(
      createHandler(),
      '/static/logo.png',
      {},
      { rawTarget: '/static/../logo.png' }
    );
    expect(response).toBeNull();
  });

  it.each([
    `/_gt/f!r/${FR_HASH}${FILE}`,
    `/_gt/fr/bad!hash${FILE}`,
    `/_gt/fr/x${FILE}`,
  ])('rejects an invalid token in %s', async (target) => {
    const response = await handle(createHandler(), target);
    expect([400, 404]).toContain(response?.status);
    expect(response?.headers.get('cache-control')).toBe('no-store');
  });

  it.each([
    `/_gt/de/${FR_HASH}${FILE}`,
    `/_gt/fr/${FR_HASH}/assets/unknown-abc123.js`,
    `/_gt/en/${FR_HASH}${FILE}`,
  ])('never splices an unknown pairing %s', async (target) => {
    const store = createStore();
    const getHeader = vi.spyOn(store, 'getHeader');
    const response = await handle(createHandler({ store }), target);
    expect([302, 400, 404]).toContain(response?.status);
    expect(response?.headers.get('etag')).toBeNull();
    expect(getHeader).not.toHaveBeenCalled();
  });
});

describe('createGTEdgeHandler cache-poisoning resistance', () => {
  it('redirects a stale hash to the canonical URL instead of splicing', async () => {
    const store = createStore();
    const getHeader = vi.spyOn(store, 'getHeader');
    const response = await handle(
      createHandler({ store }),
      `/_gt/fr/oldhash9${FILE}`
    );
    expect(response?.status).toBe(302);
    expect(response?.headers.get('location')).toBe(CHUNK_URL);
    expect(response?.headers.get('cache-control')).toBe(
      STALE_REDIRECT_CACHE_CONTROL
    );
    expect(getHeader).not.toHaveBeenCalled();
  });

  it('splices a hash from a previous manifest', async () => {
    const previous = createManifest({
      buildId: 'build-0',
      chunks: {
        [FILE]: {
          locales: {
            fr: {
              hash: 'oldhash9',
              headerFile: '/_gt-headers/fr/oldhash9.json',
            },
          },
        },
      },
    });
    const store = new MemoryAssetStore({
      chunks: { [FILE]: CHUNK_SOURCE },
      headers: { '/_gt-headers/fr/oldhash9.json': '["Salut","Ciao"]' },
    });
    const response = await handle(
      createHandler({ store, previousManifests: [previous] }),
      `/_gt/fr/oldhash9${FILE}`
    );
    expect(response?.status).toBe(200);
    expect(await response?.text()).toBe(
      'const __gt=["Salut","Ciao"];\nconsole.log(__gt[0]);\n'
    );
  });

  it('strips the query string from the cache key', async () => {
    const cache = new MemoryLruCache();
    const put = vi.spyOn(cache, 'put');
    const pending: Promise<unknown>[] = [];
    const ctx = {
      waitUntil: (promise: Promise<unknown>) => pending.push(promise),
    };
    const handler = createHandler({ cache, cacheNamespace: 'app-1' });
    await (await handle(handler, `${CHUNK_URL}?a=1`, {}, ctx))?.text();
    await (await handle(handler, `${CHUNK_URL}?b=2`, {}, ctx))?.text();
    await Promise.all(pending);
    expect(put.mock.calls.map(([key]) => key)).toEqual([`/app-1${CHUNK_URL}`]);
    expect(cache.size).toBe(1);
  });
});

describe('createGTEdgeHandler failures are never cached', () => {
  it('serves the untouched chunk with no-store when the header is missing', async () => {
    const cache = new MemoryLruCache();
    const put = vi.spyOn(cache, 'put');
    const onAfterSplice = vi.fn();
    const handler = createHandler({
      store: createStore({ header: null }),
      cache,
      hooks: { onAfterSplice },
    });
    const response = await handle(handler, CHUNK_URL);
    expect(response?.status).toBe(200);
    expect(await response?.text()).toBe(CHUNK_SOURCE);
    expect(response?.headers.get('cache-control')).toBe('no-store');
    expect(response?.headers.get('cdn-cache-control')).toBe('no-store');
    expect(response?.headers.get('x-gt-edge')).toBe('fallback');
    expect(response?.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response?.headers.get('etag')).toBeNull();
    expect(put).not.toHaveBeenCalled();
    expect(cache.size).toBe(0);
    expect(onAfterSplice).toHaveBeenCalledWith(
      expect.objectContaining({ spliced: false, locale: 'fr', file: FILE })
    );
  });

  it('serves the untouched chunk with no-store when the chunk has no header line', async () => {
    const cache = new MemoryLruCache();
    const put = vi.spyOn(cache, 'put');
    const onError = vi.fn();
    const source = 'console.log("no header");\n';
    const handler = createHandler({
      store: createStore({ chunk: source }),
      cache,
      hooks: { onError },
    });
    const response = await handle(handler, CHUNK_URL);
    expect(await response?.text()).toBe(source);
    expect(response?.headers.get('cache-control')).toBe('no-store');
    expect(response?.headers.get('cdn-cache-control')).toBe('no-store');
    expect(response?.headers.get('x-gt-edge')).toBe('fallback');
    expect(put).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(
      expect.any(GTSpliceError),
      expect.objectContaining({ rawTarget: CHUNK_URL })
    );
  });

  it.each([
    ['truncated', '["Bonjour"'],
    ['cut mid-string', '["Bonjour","Au rev'],
    ['not an array', '{"0":"Bonjour"}'],
  ])(
    'serves the untouched chunk with no-store when the header JSON is %s',
    async (_label, header) => {
      const cache = new MemoryLruCache();
      const onError = vi.fn();
      const handler = createHandler({
        store: createStore({ header }),
        cache,
        hooks: { onError },
      });
      const response = await handle(handler, CHUNK_URL);
      expect(await response?.text()).toBe(CHUNK_SOURCE);
      expect(response?.headers.get('x-gt-edge')).toBe('fallback');
      expect(response?.headers.get('cache-control')).toBe('no-store');
      expect(response?.headers.get('cdn-cache-control')).toBe('no-store');
      expect(cache.size).toBe(0);
      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'invalid-replacement' }),
        expect.objectContaining({ rawTarget: CHUNK_URL })
      );
    }
  );

  it('serves the untouched chunk with no-store when a FetchAssetStore header is an HTML SPA fallback', async () => {
    const files: Record<string, [string, string]> = {
      [FILE]: [CHUNK_SOURCE, 'application/javascript'],
      [FR_HEADER_FILE]: ['<!doctype html><html></html>', 'text/html'],
    };
    const store = new FetchAssetStore({
      origin: ORIGIN,
      fetch: async (input) => {
        const [body, contentType] =
          files[new URL(String(input)).pathname] ?? [];
        return new Response(body ?? '<!doctype html>', {
          headers: { 'content-type': contentType ?? 'text/html' },
        });
      },
    });
    const cache = new MemoryLruCache();
    const response = await handle(createHandler({ store, cache }), CHUNK_URL);
    expect(await response?.text()).toBe(CHUNK_SOURCE);
    expect(response?.headers.get('x-gt-edge')).toBe('fallback');
    expect(response?.headers.get('cache-control')).toBe('no-store');
    expect(cache.size).toBe(0);
  });

  it('serves the untouched chunk when the header file is malformed', async () => {
    const cache = new MemoryLruCache();
    const handler = createHandler({
      store: createStore({ header: '["Bonjour",\n"Au revoir"]' }),
      cache,
    });
    const response = await handle(handler, CHUNK_URL);
    expect(await response?.text()).toBe(CHUNK_SOURCE);
    expect(response?.headers.get('x-gt-edge')).toBe('fallback');
    expect(cache.size).toBe(0);
  });

  it('falls back when the header exceeds maxHeaderBytes', async () => {
    const big = `const __gt=[${'"x",'.repeat(64)}"x"];\nrun();\n`;
    const handler = createHandler({
      store: createStore({ chunk: big }),
      maxHeaderBytes: 32,
    });
    const response = await handle(handler, CHUNK_URL);
    expect(response?.headers.get('x-gt-edge')).toBe('fallback');
    expect(await response?.text()).toBe(big);
  });

  it('answers HEAD for a fallback without a body', async () => {
    const response = await handle(
      createHandler({ store: createStore({ header: null }) }),
      CHUNK_URL,
      { method: 'HEAD' }
    );
    expect(response?.body).toBeNull();
    expect(response?.headers.get('cache-control')).toBe('no-store');
  });
});

describe('createGTEdgeHandler documents and Vary hygiene', () => {
  it('serves the default document for / with the default resolver', async () => {
    const response = await handle(createHandler({ documents: 'spa' }), '/');
    expect(response?.status).toBe(200);
    expect(response?.headers.get('content-type')).toBe(
      'text/html; charset=utf-8'
    );
    expect(response?.headers.get('cache-control')).toBe('no-cache');
    expect(await response?.text()).toContain('lang="en"');
  });

  it('serves the cookie locale document with Vary: Cookie', async () => {
    const response = await handle(
      createHandler({ documents: 'spa' }),
      '/settings',
      {
        headers: { Accept: 'text/html', Cookie: 'gt_locale=fr' },
      }
    );
    expect(await response?.text()).toContain('lang="fr"');
    expect(response?.headers.get('vary') ?? '').toMatch(/cookie/i);
  });

  it.each([
    ['document', 'navigate', 'text/html', true],
    ['iframe', 'navigate', 'text/html,application/xhtml+xml', true],
    ['frame', 'navigate', 'text/html', true],
    ['fencedframe', 'navigate', 'text/html', true],
    ['iframe', 'no-cors', 'text/html', false],
    ['iframe', 'navigate', 'application/json', false],
    ['image', 'navigate', 'text/html', false],
  ])(
    'treats Sec-Fetch-Dest %s with mode %s and Accept %s as a document: %s',
    async (dest, mode, accept, served) => {
      const response = await handle(
        createHandler({ documents: 'spa' }),
        '/embed',
        {
          headers: {
            'Sec-Fetch-Dest': dest,
            'Sec-Fetch-Mode': mode,
            Accept: accept,
            Cookie: 'gt_locale=fr',
          },
        }
      );
      if (served) {
        expect(await response?.text()).toContain('lang="fr"');
      } else {
        expect(response).toBeNull();
      }
    }
  );

  it('passes through non-navigation API requests when documents: spa is enabled', async () => {
    const handler = createHandler({ documents: 'spa' });
    expect(
      await handle(handler, '/api/users', {
        headers: { Accept: 'application/json' },
      })
    ).toBeNull();
    expect(
      await handle(handler, '/api/users', {
        headers: { 'Sec-Fetch-Dest': 'empty', Accept: '*/*' },
      })
    ).toBeNull();
    expect(await handle(handler, '/api/users')).toBeNull();
  });

  it('falls back safely when a custom resolver returns a prototype key', async () => {
    for (const locale of ['__proto__', 'constructor', 'toString']) {
      const response = await handle(
        createHandler({ documents: 'spa', resolveLocale: () => locale }),
        '/'
      );
      expect(response?.status).toBe(200);
      expect(await response?.text()).toContain('lang="en"');
    }
  });

  it('emits Vary only from the resolver', async () => {
    const response = await handle(
      createHandler({
        documents: true,
        resolveLocale: () => ({ locale: 'fr', vary: ['Accept-Language'] }),
      }),
      '/index.html'
    );
    expect(await response?.text()).toContain('lang="fr"');
    expect(response?.headers.get('vary')).toBe('Accept-Language');
  });

  it('never emits Vary: Cookie on a path-routed document', async () => {
    const manifest = createManifest({ routing: 'path' });
    const response = await handle(
      createHandler({ documents: 'spa' }, manifest),
      '/fr/orders',
      { headers: { Accept: 'text/html', Cookie: 'gt_locale=en' } }
    );
    expect(await response?.text()).toContain('lang="fr"');
    expect(response?.headers.get('vary') ?? '').not.toMatch(/cookie/i);
  });

  it('accepts a bare locale string from a custom resolver', async () => {
    const response = await handle(
      createHandler({ documents: 'spa', resolveLocale: () => 'fr' }),
      '/'
    );
    expect(await response?.text()).toContain('lang="fr"');
    expect(response?.headers.get('vary')).toBeNull();
  });

  it('falls back to the default-locale document for an unknown locale', async () => {
    const response = await handle(
      createHandler({ documents: 'spa', resolveLocale: () => 'de' }),
      '/'
    );
    expect(await response?.text()).toContain('lang="en"');
  });

  it('never emits Vary on chunk URLs', async () => {
    const response = await handle(
      createHandler({
        documents: 'spa',
        resolveLocale: () => ({ locale: 'fr', vary: ['Cookie'] }),
      }),
      CHUNK_URL,
      { headers: { Cookie: 'gt_locale=en' } }
    );
    expect(response?.headers.get('vary')).toBeNull();
    expect(await response?.text()).toBe(SPLICED_SOURCE);
  });

  it('answers HEAD for a document without a body', async () => {
    const response = await handle(createHandler({ documents: 'spa' }), '/', {
      method: 'HEAD',
    });
    expect(response?.status).toBe(200);
    expect(response?.body).toBeNull();
  });

  it.each([
    ['/assets/logo.png', {}],
    ['/', { method: 'POST' }],
  ])('passes through %s', async (target, init) => {
    const response = await handle(
      createHandler({ documents: 'spa' }),
      target,
      init
    );
    expect(response).toBeNull();
  });

  it('passes through documents when documents is not enabled', async () => {
    expect(await handle(createHandler(), '/')).toBeNull();
    expect(await handle(createHandler({ documents: false }), '/')).toBeNull();
  });

  it('passes through when the document is missing from the store', async () => {
    const store = new MemoryAssetStore({});
    expect(
      await handle(createHandler({ store, documents: 'spa' }), '/')
    ).toBeNull();
  });

  it('does not serve documents under GT prefixes', async () => {
    const response = await handle(
      createHandler({ documents: 'spa' }),
      '/_gt/fr'
    );
    expect(response?.status).not.toBe(200);
  });
});

describe('createGTEdgeHandler enableI18nCookieName', () => {
  const ENABLE_COOKIE = 'gt_enable_i18n';

  it.each([
    ['cookie', '/settings', { Cookie: 'gt_locale=fr' }, 'Cookie'],
    ['path', '/fr/page', {}, 'Cookie'],
    ['header', '/page', { 'X-GT-Locale': 'fr' }, 'x-gt-locale, Cookie'],
  ] as const)(
    'serves the default document privately under %s routing while i18n is disabled',
    async (routing, target, routingHeaders, enabledVary) => {
      const handler = createHandler(
        { documents: 'spa' },
        createManifest({ routing, enableI18nCookieName: ENABLE_COOKIE })
      );
      const get = (enableCookie: string | undefined) => {
        const cookies = [
          'Cookie' in routingHeaders ? routingHeaders.Cookie : undefined,
          enableCookie,
        ].filter((cookie) => cookie !== undefined);
        return handle(handler, target, {
          headers: {
            ...routingHeaders,
            Accept: 'text/html',
            ...(cookies.length > 0 ? { Cookie: cookies.join('; ') } : {}),
          },
        });
      };

      const disabled = await get(`${ENABLE_COOKIE}=false`);
      expect(await disabled?.text()).toContain('lang="en"');
      expect(disabled?.headers.get('vary')).toBe('Cookie');
      expect(disabled?.headers.get('cache-control')).toBe('private, no-store');

      for (const enableCookie of [`${ENABLE_COOKIE}=true`, undefined]) {
        const enabled = await get(enableCookie);
        expect(await enabled?.text()).toContain('lang="fr"');
        expect(enabled?.headers.get('vary')).toBe(enabledVary);
        expect(enabled?.headers.get('cache-control')).toBe('no-cache');
      }
    }
  );

  it.each([
    ['path routing', { routing: 'path' }, {}, '/fr/page', {}, 'Cookie'],
    [
      'header routing',
      { routing: 'header' },
      {},
      '/page',
      { 'X-GT-Locale': 'fr' },
      'x-gt-locale, Cookie',
    ],
    [
      'a custom resolver',
      {},
      {
        resolveLocale: () => ({
          locale: 'fr',
          vary: ['cookie', 'Accept-Language'],
        }),
      },
      '/page',
      {},
      'cookie, Accept-Language',
    ],
  ] as const)(
    'varies enabled documents on Cookie under %s so an HTTP cache misses for opted-out requests',
    async (_label, manifest, options, target, routingHeaders, enabledVary) => {
      const handler = createHandler(
        {
          documents: 'spa',
          ...options,
          hooks: {
            rewriteHeaders(headers, event) {
              if (
                event.kind === 'document' &&
                headers.get('cache-control') === 'no-cache'
              ) {
                headers.set('Cache-Control', 'public, max-age=300');
              }
            },
          },
        },
        createManifest({ ...manifest, enableI18nCookieName: ENABLE_COOKIE })
      );
      const enabledRequest = request(target, {
        headers: { ...routingHeaders, Accept: 'text/html' },
      });
      const optedOutRequest = request(target, {
        headers: {
          ...routingHeaders,
          Accept: 'text/html',
          Cookie: `${ENABLE_COOKIE}=false`,
        },
      });

      const enabled = await handler.handle(enabledRequest, {});
      expect(await enabled?.text()).toContain('lang="fr"');
      expect(enabled?.headers.get('vary')).toBe(enabledVary);
      expect(enabled?.headers.get('cache-control')).toBe('public, max-age=300');
      const selectsStoredVariant = (enabled?.headers.get('vary') ?? '')
        .split(',')
        .map((field) => field.trim())
        .every(
          (field) =>
            optedOutRequest.headers.get(field) ===
            enabledRequest.headers.get(field)
        );
      expect(selectsStoredVariant).toBe(false);

      const disabled = await handler.handle(optedOutRequest, {});
      expect(await disabled?.text()).toContain('lang="en"');
      expect(disabled?.headers.get('vary')).toBe('Cookie');
      expect(disabled?.headers.get('cache-control')).toBe('private, no-store');
    }
  );

  it('bypasses a custom resolveLocale while i18n is disabled', async () => {
    const resolveLocale = vi.fn(() => 'fr');
    const response = await handle(
      createHandler(
        { documents: 'spa', resolveLocale },
        createManifest({ enableI18nCookieName: ENABLE_COOKIE })
      ),
      '/',
      { headers: { Cookie: `${ENABLE_COOKIE}=false` } }
    );
    expect(await response?.text()).toContain('lang="en"');
    expect(resolveLocale).not.toHaveBeenCalled();
  });

  it('ignores the cookie when the manifest names no enableI18nCookieName', async () => {
    const response = await handle(
      createHandler({ documents: 'spa' }, createManifest({ routing: 'path' })),
      '/fr/page',
      { headers: { Accept: 'text/html', Cookie: `${ENABLE_COOKIE}=false` } }
    );
    expect(await response?.text()).toContain('lang="fr"');
    expect(response?.headers.get('vary')).toBeNull();
    expect(response?.headers.get('cache-control')).toBe('no-cache');
  });

  it('keeps localized chunks served while i18n is disabled', async () => {
    const response = await handle(
      createHandler(
        { documents: 'spa' },
        createManifest({ enableI18nCookieName: ENABLE_COOKIE })
      ),
      CHUNK_URL,
      { headers: { Cookie: `${ENABLE_COOKIE}=false` } }
    );
    expect(await response?.text()).toBe(SPLICED_SOURCE);
    expect(response?.headers.get('vary')).toBeNull();
  });
});

describe('createGTEdgeHandler live switching', () => {
  function liveHandler(options: Partial<GTEdgeHandlerOptions> = {}) {
    return createHandler(options, createLiveManifest());
  }

  it('wraps the spliced header in the live-switch callee', async () => {
    const response = await handle(liveHandler(), CHUNK_URL);
    expect(await response?.text()).toBe(
      `const __gt=__gtM("${LAYOUT_ID}","fr",["Bonjour","Au revoir"]);\nconsole.log(__gt[0]);\n`
    );
  });

  it('serves per-chunk slots as JSON', async () => {
    const response = await handle(
      liveHandler(),
      `/_gt/slots/fr/${LAYOUT_ID}.json`
    );
    expect(response?.status).toBe(200);
    expect(response?.headers.get('content-type')).toBe(
      'application/json; charset=utf-8'
    );
    expect(response?.headers.get('cache-control')).toBe(
      'public, max-age=300, stale-while-revalidate=86400'
    );
    expect(response?.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await response?.json()).toEqual(['Bonjour', 'Au revoir']);
  });

  it('serves default-locale slots for switching back', async () => {
    const response = await handle(
      liveHandler(),
      `/_gt/slots/en/${LAYOUT_ID}.json`
    );
    expect(await response?.json()).toEqual(['Hello', 'Bye']);
  });

  it('returns 404 with x-gt-edge-error for an unknown chunk id', async () => {
    const response = await handle(
      liveHandler(),
      '/_gt/slots/fr/AAAAAAAAAAAAAAAA.json'
    );
    expect(response?.status).toBe(404);
    expect(response?.headers.get('x-gt-edge-error')).toBe('unknown-chunk');
  });

  it.each(['POST', 'PUT', 'DELETE'])(
    'returns 405 for %s on slots',
    async (method) => {
      const response = await handle(
        liveHandler(),
        `/_gt/slots/fr/${LAYOUT_ID}.json`,
        { method }
      );
      expect(response?.status).toBe(405);
      expect(response?.headers.get('allow')).toBe('GET, HEAD');
    }
  );

  it('serves a batched switch payload', async () => {
    const response = await handle(
      liveHandler(),
      `/_gt/switch?locale=fr&chunks=${LAYOUT_ID}`
    );
    expect(response?.status).toBe(200);
    expect(response?.headers.get('content-type')).toBe(
      'application/json; charset=utf-8'
    );
    expect(await response?.json()).toEqual({
      locale: 'fr',
      slots: { [LAYOUT_ID]: ['Bonjour', 'Au revoir'] },
    });
  });

  it('returns 400 for a raw traversal under the slots prefix', async () => {
    const response = await handle(
      liveHandler(),
      `/_gt/slots/fr/${LAYOUT_ID}.json`,
      {},
      { rawTarget: `/_gt/slots/fr/%2e%2e/${LAYOUT_ID}.json` }
    );
    expect(response?.status).toBe(400);
  });
});

describe('createGTEdgeHandler pass-through', () => {
  it.each(['/assets/app-abc123.js', '/favicon.ico', '/api/users'])(
    'returns null for %s',
    async (target) => {
      expect(await handle(createHandler(), target)).toBeNull();
    }
  );

  it('passes every request carrying the internal secret through', async () => {
    const response = await handle(
      createHandler({ internalSecret: 's3cret' }),
      CHUNK_URL,
      { headers: { [INTERNAL_FETCH_HEADER]: 's3cret' } }
    );
    expect(response).toBeNull();
  });

  it('does not deadlock when FetchAssetStore self-fetches manifestFromStore asynchronously', async () => {
    const manifest = createManifest();
    const originFiles: Record<string, string> = {
      '/_gt-headers/manifest.json': JSON.stringify(manifest),
      [FILE]: CHUNK_SOURCE,
      [FR_HEADER_FILE]: '["Bonjour","Au revoir"]',
    };

    const customHeader = 'x-custom-gt-internal';
    const selfFetch: typeof fetch = async (input, init) => {
      await Promise.resolve();
      const request =
        input instanceof Request ? input : new Request(input, init);
      const handled = await handler.handle(request);
      if (handled) return handled;
      const pathname = new URL(request.url).pathname;
      const body = originFiles[pathname];
      return body !== undefined
        ? new Response(body, { status: 200 })
        : new Response('Not Found', { status: 404 });
    };

    const handler = createGTEdgeHandler({
      store: new FetchAssetStore({
        origin: ORIGIN,
        fetch: selfFetch,
        internalSecret: 'loop-secret',
        internalHeader: customHeader,
      }),
      internalSecret: 'loop-secret',
      internalHeader: customHeader,
    });

    const response = await handle(handler, CHUNK_URL);
    expect(response?.status).toBe(200);
    expect(await response?.text()).toBe(SPLICED_SOURCE);
  });

  it('returns 404 for custom headersPrefix when manifest fails to load', async () => {
    const brokenStore = new MemoryAssetStore({});
    const byOption = createGTEdgeHandler({
      store: brokenStore,
      headersPrefix: '/private-gt',
      manifest: async () => {
        throw new Error('store unavailable');
      },
    });
    expect(
      (await handle(byOption, '/private-gt/fr/frhash01.json'))?.status
    ).toBe(404);

    const byManifestPath = createGTEdgeHandler({
      store: brokenStore,
      manifestPath: '/custom-headers/manifest.json',
    });
    expect(
      (await handle(byManifestPath, '/custom-headers/fr/frhash01.json'))?.status
    ).toBe(404);
  });
});

describe('createGTEdgeHandler previous deploys', () => {
  const SHARED_FILE = '/app.js';
  const SHARED_HEADER = '/_gt-headers/fr/app.json';
  const OLD_SOURCE = 'const __gt=["Old"];\nold();\n';
  const NEW_SOURCE = 'const __gt=["New"];\nnext();\n';
  const OLD_ID = 'OldLayoutId00000';
  const NEW_ID = 'NewLayoutId00000';

  function deploy(
    hash: string,
    id: string,
    live: boolean,
    buildId: string
  ): GTSpliceManifest {
    const base = live ? createLiveManifest() : createManifest();
    return {
      ...base,
      buildId,
      chunks: {
        [SHARED_FILE]: {
          ...(live ? { id, slots: 1 } : {}),
          locales: { fr: { hash, headerFile: SHARED_HEADER } },
        },
      },
    };
  }

  function archiveStore(): MemoryAssetStore {
    return new MemoryAssetStore({
      chunks: { [SHARED_FILE]: NEW_SOURCE },
      headers: { [SHARED_HEADER]: '["Nouveau"]' },
      fallbackAssets: {
        [SHARED_FILE]: OLD_SOURCE,
        [SHARED_HEADER]: '["Ancien"]',
      },
    });
  }

  it('reads a previous manifest chunk and header from the archive before the primary store', async () => {
    const handler = createGTEdgeHandler({
      manifest: deploy('newhash1', NEW_ID, false, 'build-2'),
      previousManifests: [deploy('oldhash1', OLD_ID, false, 'build-1')],
      store: archiveStore(),
    });
    const previous = await handle(handler, `/_gt/fr/oldhash1${SHARED_FILE}`);
    expect(await previous?.text()).toBe('const __gt=["Ancien"];\nold();\n');
    expect(previous?.headers.get('etag')).toBe('"gt-fr-oldhash1"');
    const current = await handle(handler, `/_gt/fr/newhash1${SHARED_FILE}`);
    expect(await current?.text()).toBe('const __gt=["Nouveau"];\nnext();\n');
  });

  it('falls back to the primary store when the archive lacks a previous asset', async () => {
    const handler = createGTEdgeHandler({
      manifest: deploy('newhash1', NEW_ID, false, 'build-2'),
      previousManifests: [deploy('oldhash1', OLD_ID, false, 'build-1')],
      store: new MemoryAssetStore({
        chunks: { [SHARED_FILE]: NEW_SOURCE },
        headers: { [SHARED_HEADER]: '["Nouveau"]' },
      }),
    });
    const response = await handle(handler, `/_gt/fr/oldhash1${SHARED_FILE}`);
    expect(await response?.text()).toBe('const __gt=["Nouveau"];\nnext();\n');
  });

  it('reads previous slots from the archive for slot and batch requests', async () => {
    const handler = createGTEdgeHandler({
      manifest: deploy('newhash1', NEW_ID, true, 'build-2'),
      previousManifests: [deploy('oldhash1', OLD_ID, true, 'build-1')],
      store: archiveStore(),
    });
    const slot = await handle(handler, `/_gt/slots/fr/${OLD_ID}.json`);
    expect(await slot?.json()).toEqual(['Ancien']);
    const batch = await handle(
      handler,
      `/_gt/switch?locale=fr&chunks=${OLD_ID},${NEW_ID}`
    );
    expect(await batch?.json()).toEqual({
      locale: 'fr',
      slots: { [NEW_ID]: ['Nouveau'], [OLD_ID]: ['Ancien'] },
    });
  });

  it('keeps serving the current manifest and its private prefix when previousManifests fails', async () => {
    const onError = vi.fn();
    const failure = new Error('archive index unavailable');
    const headerFile = '/private-gt/fr/frhash01.json';
    const handler = createGTEdgeHandler({
      manifest: createManifest({
        headersPrefix: '/private-gt',
        chunks: {
          [FILE]: { locales: { fr: { hash: FR_HASH, headerFile } } },
        },
        documents: { en: '/index.html' },
      }),
      previousManifests: async () => {
        throw failure;
      },
      store: new MemoryAssetStore({
        chunks: { [FILE]: CHUNK_SOURCE },
        headers: { [headerFile]: '["Bonjour","Au revoir"]' },
      }),
      hooks: { onError },
    });
    expect((await handle(handler, headerFile))?.status).toBe(404);
    expect((await handle(handler, '/private-gt/manifest.json'))?.status).toBe(
      404
    );
    const chunk = await handle(handler, CHUNK_URL);
    expect(await chunk?.text()).toBe(SPLICED_SOURCE);
    expect(onError).toHaveBeenCalledWith(failure, undefined);
  });

  it('serves new JS after a deploy that changes the chunk but not its translations', async () => {
    const cache = new MemoryLruCache();
    const pending: Promise<unknown>[] = [];
    const ctx = {
      waitUntil: (promise: Promise<unknown>) => pending.push(promise),
    };
    const v1 = createManifest({
      chunks: {
        '/assets/app-v1.js': {
          locales: { fr: { hash: FR_HASH, headerFile: FR_HEADER_FILE } },
        },
        '/assets/app.js': {
          locales: {
            fr: { hash: 'combined1', headerFile: FR_HEADER_FILE },
          },
        },
      },
    });
    const v2 = createManifest({
      chunks: {
        '/assets/app-v2.js': {
          locales: { fr: { hash: FR_HASH, headerFile: FR_HEADER_FILE } },
        },
        '/assets/app.js': {
          locales: {
            fr: { hash: 'combined2', headerFile: FR_HEADER_FILE },
          },
        },
      },
    });
    const sources: Record<string, string> = {
      '/assets/app-v1.js': 'const __gt=["Hello","Bye"];\nv1();\n',
      '/assets/app-v2.js': 'const __gt=["Hello","Bye"];\nv2();\n',
      '/assets/app.js': 'const __gt=["Hello","Bye"];\nv1();\n',
    };
    let current = v1;
    const handler = createGTEdgeHandler({
      manifest: () => current,
      cache,
      store: {
        getChunk: async (path) =>
          sources[path] === undefined
            ? null
            : { body: new Response(sources[path]).body! },
        getHeader: async () => '["Bonjour","Au revoir"]',
        getDocument: async () => null,
      },
    });

    const v1Named = await handle(
      handler,
      `/_gt/fr/${FR_HASH}/assets/app-v1.js`,
      {},
      ctx
    );
    expect(await v1Named?.text()).toContain('v1();');
    const v1Combined = await handle(
      handler,
      '/_gt/fr/combined1/assets/app.js',
      {},
      ctx
    );
    expect(await v1Combined?.text()).toContain('v1();');
    const v1Etag = v1Combined?.headers.get('etag') ?? '';
    await Promise.all(pending);

    current = v2;
    sources['/assets/app.js'] = 'const __gt=["Hello","Bye"];\nv2();\n';
    const v2Named = await handle(
      handler,
      `/_gt/fr/${FR_HASH}/assets/app-v2.js`,
      {},
      ctx
    );
    expect(v2Named?.status).toBe(200);
    expect(await v2Named?.text()).toBe(
      'const __gt=["Bonjour","Au revoir"];\nv2();\n'
    );
    const v2Combined = await handle(
      handler,
      '/_gt/fr/combined2/assets/app.js',
      { headers: { 'If-None-Match': v1Etag } },
      ctx
    );
    expect(v2Combined?.status).toBe(200);
    expect(await v2Combined?.text()).toBe(
      'const __gt=["Bonjour","Au revoir"];\nv2();\n'
    );
    const stale = await handle(handler, '/_gt/fr/combined1/assets/app.js');
    expect(stale?.status).toBe(302);
    expect(stale?.headers.get('location')).toBe(
      '/_gt/fr/combined2/assets/app.js'
    );
  });
});

describe('createGTEdgeHandler rewriteHeaders with caching', () => {
  it('applies rewriteHeaders per request on cache misses and hits without caching the result', async () => {
    const cache = new MemoryLruCache();
    const onCacheHit = vi.fn();
    const pending: Promise<unknown>[] = [];
    const ctx = {
      waitUntil: (promise: Promise<unknown>) => pending.push(promise),
    };
    const handler = createHandler({
      cache,
      cacheNamespace: 'app-1',
      hooks: {
        onCacheHit,
        rewriteHeaders(headers, event) {
          const origin = event.request.headers.get('origin');
          headers.set('Vary', 'Origin');
          if (origin) headers.set('Access-Control-Allow-Origin', origin);
        },
      },
    });

    const first = await handle(
      handler,
      CHUNK_URL,
      { headers: { Origin: 'https://a.example' } },
      ctx
    );
    expect(await first?.text()).toBe(SPLICED_SOURCE);
    await Promise.all(pending);
    const second = await handle(
      handler,
      CHUNK_URL,
      { headers: { Origin: 'https://b.example' } },
      ctx
    );
    const head = await handle(handler, CHUNK_URL, { method: 'HEAD' }, ctx);

    expect(onCacheHit).toHaveBeenCalledTimes(2);
    expect(first?.headers.get('access-control-allow-origin')).toBe(
      'https://a.example'
    );
    expect(second?.headers.get('access-control-allow-origin')).toBe(
      'https://b.example'
    );
    expect(second?.headers.get('vary')).toBe('Origin');
    expect(await second?.text()).toBe(SPLICED_SOURCE);
    expect(head?.body).toBeNull();
    expect(head?.headers.get('access-control-allow-origin')).toBeNull();
    expect(head?.headers.get('etag')).toBe(`"gt-fr-${FR_HASH}"`);
    const stored = await cache.match(`/app-1${CHUNK_URL}`, request(CHUNK_URL));
    expect(stored?.headers.get('access-control-allow-origin')).toBeNull();
    expect(stored?.headers.get('vary')).toBeNull();
  });
});

describe('createGTEdgeHandler corrupt slot headers', () => {
  it.each([
    ['slot', `/_gt/slots/fr/${LAYOUT_ID}.json`],
    ['batch', `/_gt/switch?locale=fr&chunks=${LAYOUT_ID}`],
  ])(
    'refuses to serve truncated header JSON as a %s response',
    async (_label, target) => {
      const onError = vi.fn();
      const handler = createHandler(
        {
          store: createStore({ header: '["Bonjour"' }),
          hooks: { onError },
        },
        createLiveManifest()
      );
      const response = await handle(handler, target);
      expect(response?.status).toBe(500);
      expect(response?.headers.get('cache-control')).toBe('no-store');
      expect(response?.headers.get('x-gt-edge-error')).toBe('malformed-slots');
      expect(await response?.text()).not.toContain('Bonjour');
      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'invalid-replacement' }),
        expect.objectContaining({ rawTarget: target })
      );
    }
  );
});

describe('createGTEdgeHandler percent-encoded and special chunk filenames', () => {
  it('serves URL-encoded manifest keys through FetchAssetStore and preserves redirects', async () => {
    const encodedSpace = '/assets/my%20app.js';
    const encodedHash = '/assets/report%231.js';
    const manifest = createManifest({
      chunks: {
        [encodedSpace]: {
          locales: {
            fr: { hash: FR_HASH, headerFile: '/_gt-headers/fr/space.json' },
          },
        },
        [encodedHash]: {
          locales: {
            fr: { hash: FR_HASH, headerFile: '/_gt-headers/fr/report.json' },
          },
        },
      },
    });
    const originFiles: Record<string, string> = {
      [encodedSpace]: 'const __gt=["Space"];\nconsole.log("space", __gt[0]);\n',
      [encodedHash]:
        'const __gt=["Report"];\nconsole.log("report", __gt[0]);\n',
      '/_gt-headers/fr/space.json': '["Espace"]',
      '/_gt-headers/fr/report.json': '["Rapport"]',
    };
    const requestedPaths: string[] = [];
    const originFetch: typeof fetch = async (input) => {
      const target = typeof input === 'string' ? input : (input as Request).url;
      const pathname = new URL(target).pathname;
      requestedPaths.push(pathname);
      const body = originFiles[pathname];
      return body !== undefined
        ? new Response(body, { status: 200 })
        : new Response('Not Found', { status: 404 });
    };
    const handler = createGTEdgeHandler({
      manifest,
      store: new FetchAssetStore({ origin: ORIGIN, fetch: originFetch }),
    });

    const spaceRes = await handle(handler, `/_gt/fr/${FR_HASH}${encodedSpace}`);
    expect(spaceRes?.status).toBe(200);
    expect(await spaceRes?.text()).toBe(
      'const __gt=["Espace"];\nconsole.log("space", __gt[0]);\n'
    );

    const reportRes = await handle(handler, `/_gt/fr/${FR_HASH}${encodedHash}`);
    expect(reportRes?.status).toBe(200);
    expect(await reportRes?.text()).toBe(
      'const __gt=["Rapport"];\nconsole.log("report", __gt[0]);\n'
    );
    expect(requestedPaths).toContain(encodedSpace);
    expect(requestedPaths).toContain(encodedHash);

    const stale = await handle(handler, `/_gt/fr/oldhash01${encodedSpace}`);
    expect(stale?.status).toBe(302);
    expect(stale?.headers.get('location')).toBe(
      `/_gt/fr/${FR_HASH}${encodedSpace}`
    );

    const map = await handle(handler, `/_gt/fr/${FR_HASH}${encodedHash}.map`);
    expect(map?.status).toBe(302);
    expect(map?.headers.get('location')).toBe(`${encodedHash}.map`);
  });

  it('keeps literal space and percent-encoded sibling chunks isolated in WebCacheAdapter', async () => {
    const literalSpace = '/assets/my app.js';
    const encodedSpace = '/assets/my%20app.js';
    const manifest = createManifest({
      chunks: {
        [literalSpace]: {
          locales: {
            fr: { hash: FR_HASH, headerFile: '/_gt-headers/fr/lit.json' },
          },
        },
        [encodedSpace]: {
          locales: {
            fr: { hash: FR_HASH, headerFile: '/_gt-headers/fr/enc.json' },
          },
        },
      },
    });
    const store = new MemoryAssetStore({
      chunks: {
        [literalSpace]: 'const __gt=["A"];\nconsole.log("literal", __gt[0]);\n',
        [encodedSpace]: 'const __gt=["B"];\nconsole.log("encoded", __gt[0]);\n',
      },
      headers: {
        '/_gt-headers/fr/lit.json': '["Alpha"]',
        '/_gt-headers/fr/enc.json': '["Beta"]',
      },
    });
    const webStore = new Map<string, { body: string; headers: Headers }>();
    const cache = new WebCacheAdapter({
      async match(req) {
        const hit = webStore.get(req.url);
        return hit
          ? new Response(hit.body, {
              status: 200,
              headers: new Headers(hit.headers),
            })
          : undefined;
      },
      async put(req, res) {
        webStore.set(req.url, {
          body: await res.text(),
          headers: new Headers(res.headers),
        });
      },
    });
    const pending: Promise<unknown>[] = [];
    const ctx = {
      waitUntil: (promise: Promise<unknown>) => pending.push(promise),
    };
    const handler = createGTEdgeHandler({
      manifest,
      store,
      cache,
      cacheNamespace: 'ns',
    });

    const literalFirst = await handle(
      handler,
      `/_gt/fr/${FR_HASH}/assets/my%20app.js`,
      {},
      ctx
    );
    expect(await literalFirst?.text()).toBe(
      'const __gt=["Alpha"];\nconsole.log("literal", __gt[0]);\n'
    );
    await Promise.all(pending);

    const encodedFirst = await handle(
      handler,
      `/_gt/fr/${FR_HASH}/assets/my%2520app.js`,
      {},
      ctx
    );
    expect(await encodedFirst?.text()).toBe(
      'const __gt=["Beta"];\nconsole.log("encoded", __gt[0]);\n'
    );
    await Promise.all(pending);

    expect(webStore.size).toBe(2);
    const literalCached = await handle(
      handler,
      `/_gt/fr/${FR_HASH}/assets/my%20app.js`,
      {},
      ctx
    );
    const encodedCached = await handle(
      handler,
      `/_gt/fr/${FR_HASH}/assets/my%2520app.js`,
      {},
      ctx
    );
    expect(await literalCached?.text()).toBe(
      'const __gt=["Alpha"];\nconsole.log("literal", __gt[0]);\n'
    );
    expect(await encodedCached?.text()).toBe(
      'const __gt=["Beta"];\nconsole.log("encoded", __gt[0]);\n'
    );
  });
});

describe('createGTEdgeHandler previous-deploy fixed-name passthrough chunks', () => {
  const OLD_HASH = 'oldhash1';
  const NEW_HASH = 'newhash2';
  const WORKER = '/assets/worker.js';
  const previousManifest = createManifest({
    chunks: {
      [FILE]: {
        locales: {
          fr: { hash: OLD_HASH, headerFile: FR_HEADER_FILE },
        },
      },
    },
    passthroughChunks: [WORKER],
  });
  const currentManifest = createManifest({
    chunks: {
      [FILE]: {
        locales: {
          fr: { hash: NEW_HASH, headerFile: FR_HEADER_FILE },
        },
      },
    },
    passthroughChunks: [WORKER],
  });

  it('redirects to the current canonical URL instead of serving new bytes under the old immutable hash when no previous copy exists', async () => {
    const store = new MemoryAssetStore({
      chunks: { [FILE]: CHUNK_SOURCE, [WORKER]: '/* worker v2 */' },
      headers: { [FR_HEADER_FILE]: '["Bonjour","Au revoir"]' },
    });
    const handler = createGTEdgeHandler({
      store,
      manifest: currentManifest,
      previousManifests: [previousManifest],
    });
    const response = await handle(handler, `/_gt/fr/${OLD_HASH}${WORKER}`, {
      headers: { 'if-none-match': `"gt-fr-${OLD_HASH}"` },
    });
    expect(response?.status).toBe(302);
    expect(response?.headers.get('location')).toBe(
      `/_gt/fr/${NEW_HASH}${WORKER}`
    );
    expect(response?.headers.get('cache-control')).toBe(
      STALE_REDIRECT_CACHE_CONTROL
    );
  });

  it('serves the previous copy as immutable when getFallbackAsset provides it', async () => {
    const base = new MemoryAssetStore({
      chunks: { [FILE]: CHUNK_SOURCE, [WORKER]: '/* worker v2 */' },
      headers: { [FR_HEADER_FILE]: '["Bonjour","Au revoir"]' },
    });
    const fallback = new MemoryAssetStore({
      chunks: { [WORKER]: '/* worker v1 */' },
    });
    const handler = createGTEdgeHandler({
      store: {
        getChunk: (path) => base.getChunk(path),
        getHeader: (path) => base.getHeader(path),
        getDocument: (path) => base.getDocument(path),
        getFallbackAsset: (path) => fallback.getChunk(path),
      },
      manifest: currentManifest,
      previousManifests: [previousManifest],
    });
    const response = await handle(handler, `/_gt/fr/${OLD_HASH}${WORKER}`);
    expect(response?.status).toBe(200);
    expect(await response?.text()).toBe('/* worker v1 */');
    expect(response?.headers.get('cache-control')).toBe(
      IMMUTABLE_CACHE_CONTROL
    );
  });

  it("redirects instead of serving another previous build's copy when several previous builds share the path", async () => {
    const MID_HASH = 'midhash3';
    const middleManifest = createManifest({
      chunks: {
        [FILE]: {
          locales: {
            fr: { hash: MID_HASH, headerFile: FR_HEADER_FILE },
          },
        },
      },
      passthroughChunks: [WORKER],
    });
    const base = new MemoryAssetStore({
      chunks: { [FILE]: CHUNK_SOURCE, [WORKER]: '/* worker v3 */' },
      headers: { [FR_HEADER_FILE]: '["Bonjour","Au revoir"]' },
    });
    const fallback = new MemoryAssetStore({
      chunks: { [WORKER]: '/* worker v2 */' },
    });
    const handler = createGTEdgeHandler({
      store: {
        getChunk: (path) => base.getChunk(path),
        getHeader: (path) => base.getHeader(path),
        getDocument: (path) => base.getDocument(path),
        getFallbackAsset: (path) => fallback.getChunk(path),
      },
      manifest: currentManifest,
      previousManifests: [middleManifest, previousManifest],
    });
    const response = await handle(handler, `/_gt/fr/${OLD_HASH}${WORKER}`, {
      headers: { 'if-none-match': `"gt-fr-${OLD_HASH}"` },
    });
    expect(response?.status).toBe(302);
    expect(response?.headers.get('location')).toBe(
      `/_gt/fr/${NEW_HASH}${WORKER}`
    );
    expect(response?.headers.get('cache-control')).toBe(
      STALE_REDIRECT_CACHE_CONTROL
    );
  });

  it('redirects to the translated chunk once the current build translates a previously passed-through path', async () => {
    const WORKER_HASH = 'workhash';
    const WORKER_HEADER_FILE = '/_gt-headers/fr/workhash.json';
    const store = new MemoryAssetStore({
      chunks: {
        [FILE]: CHUNK_SOURCE,
        [WORKER]: 'const __gt=["Hello"];\nconsole.log(__gt[0]);\n',
      },
      headers: {
        [FR_HEADER_FILE]: '["Bonjour","Au revoir"]',
        [WORKER_HEADER_FILE]: '["Bonjour"]',
      },
    });
    const handler = createGTEdgeHandler({
      store,
      manifest: createManifest({
        chunks: {
          [FILE]: {
            locales: {
              fr: { hash: NEW_HASH, headerFile: FR_HEADER_FILE },
            },
          },
          [WORKER]: {
            locales: {
              fr: { hash: WORKER_HASH, headerFile: WORKER_HEADER_FILE },
            },
          },
        },
        passthroughChunks: [],
      }),
      previousManifests: [previousManifest],
    });
    const response = await handle(handler, `/_gt/fr/${OLD_HASH}${WORKER}`);
    expect(response?.status).toBe(302);
    expect(response?.headers.get('location')).toBe(
      `/_gt/fr/${WORKER_HASH}${WORKER}`
    );
    expect(response?.headers.get('cache-control')).toBe(
      STALE_REDIRECT_CACHE_CONTROL
    );
  });

  it('serves an archived passthrough chunk when two retained releases share the same locale hash and the current release removed it', async () => {
    const secondPrevious = createManifest({
      buildId: 'release-2',
      chunks: {
        [FILE]: {
          locales: {
            fr: { hash: OLD_HASH, headerFile: FR_HEADER_FILE },
          },
        },
      },
      passthroughChunks: [WORKER],
    });
    const base = new MemoryAssetStore({
      chunks: { [FILE]: CHUNK_SOURCE },
      headers: { [FR_HEADER_FILE]: '["Bonjour","Au revoir"]' },
    });
    const fallback = new MemoryAssetStore({
      chunks: { [WORKER]: '/* worker v1 */' },
    });
    const handler = createGTEdgeHandler({
      store: {
        getChunk: (path) => base.getChunk(path),
        getHeader: (path) => base.getHeader(path),
        getDocument: (path) => base.getDocument(path),
        getFallbackAsset: (path) => fallback.getChunk(path),
      },
      manifest: createManifest({
        chunks: {
          [FILE]: {
            locales: {
              fr: { hash: NEW_HASH, headerFile: FR_HEADER_FILE },
            },
          },
        },
        passthroughChunks: [],
      }),
      previousManifests: [secondPrevious, previousManifest],
    });
    const response = await handle(handler, `/_gt/fr/${OLD_HASH}${WORKER}`);
    expect(response?.status).toBe(200);
    expect(await response?.text()).toBe('/* worker v1 */');
    expect(response?.headers.get('cache-control')).toBe(
      IMMUTABLE_CACHE_CONTROL
    );
  });
});
