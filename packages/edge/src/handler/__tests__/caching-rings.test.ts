import { describe, expect, it, vi } from 'vitest';
import {
  MemoryLruCache,
  NoopCache,
  WebCacheAdapter,
  type WebCacheLike,
} from '../../caches/caches.js';
import {
  DEFAULT_MEMORY_CACHE_MAX_ENTRIES,
  INTERNAL_FETCH_HEADER,
} from '../../core/constants.js';
import { matchChunkRequest } from '../../core/routing.js';
import { spliceChunkStream } from '../../core/splice.js';
import type {
  AssetStore,
  CacheStore,
  GTEdgeHandlerOptions,
  GTEdgePlugin,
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
const CACHE_NAMESPACE = 'app-1';
const CACHE_KEY = `/${CACHE_NAMESPACE}${CHUNK_URL}`;
const CHUNK_SOURCE = 'const __gt=["Hello"];\nconsole.log(__gt[0]);\n';
const SPLICED_SOURCE = 'const __gt=["Bonjour"];\nconsole.log(__gt[0]);\n';

const manifest: GTSpliceManifest = {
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
    [FILE]: { locales: { fr: { hash: FR_HASH, headerFile: FR_HEADER_FILE } } },
  },
  documents: { en: '/index.html' },
  liveSwitch: null,
  buildId: 'build-1',
};

function createStore(): MemoryAssetStore {
  return new MemoryAssetStore({
    chunks: { [FILE]: CHUNK_SOURCE },
    headers: { [FR_HEADER_FILE]: '["Bonjour"]\n' },
  });
}

function createCtx() {
  const pending: Promise<unknown>[] = [];
  return {
    pending,
    ctx: {
      waitUntil: (promise: Promise<unknown>) => void pending.push(promise),
    },
    flush: () => Promise.all(pending),
  };
}

function chunkRequest(target = CHUNK_URL, init: RequestInit = {}): Request {
  return new Request(`${ORIGIN}${target}`, init);
}

function handlerWith(options: Partial<GTEdgeHandlerOptions> = {}) {
  return createGTEdgeHandler({
    manifest,
    store: createStore(),
    cacheNamespace: CACHE_NAMESPACE,
    ...options,
  });
}

function bytesResponse(size: number, headers: Record<string, string> = {}) {
  return new Response(new Uint8Array(size), { status: 200, headers });
}

describe('Ring 1 defaults', () => {
  it('loads the manifest from the store when none is given', async () => {
    const store = new MemoryAssetStore({
      chunks: { [FILE]: CHUNK_SOURCE },
      headers: {
        [FR_HEADER_FILE]: '["Bonjour"]',
        '/_gt-headers/manifest.json': JSON.stringify(manifest),
      },
      text: { '/_gt-headers/manifest.json': JSON.stringify(manifest) },
    });
    const handler = createGTEdge({ store });
    const response = await handler.handle(chunkRequest());
    expect(await response?.text()).toBe(SPLICED_SOURCE);
  });

  it('uses no cache by default', async () => {
    const store = createStore();
    const getChunk = vi.spyOn(store, 'getChunk');
    const handler = handlerWith({ store });
    await (await handler.handle(chunkRequest()))?.text();
    await (await handler.handle(chunkRequest()))?.text();
    expect(getChunk).toHaveBeenCalledTimes(2);
  });
});

describe('Ring 2 custom cache', () => {
  it('serves the second request from the memory cache with zero store reads', async () => {
    const store = createStore();
    const getChunk = vi.spyOn(store, 'getChunk');
    const getHeader = vi.spyOn(store, 'getHeader');
    const cache = new MemoryLruCache();
    const onCacheHit = vi.fn();
    const onCacheMiss = vi.fn();
    const handler = handlerWith({
      store,
      cache,
      hooks: { onCacheHit, onCacheMiss },
    });
    const { ctx, flush } = createCtx();

    const first = await handler.handle(chunkRequest(), ctx);
    expect(await first?.text()).toBe(SPLICED_SOURCE);
    await flush();
    expect(cache.size).toBe(1);

    const second = await handler.handle(chunkRequest(), ctx);
    expect(await second?.text()).toBe(SPLICED_SOURCE);
    expect(second?.headers.get('etag')).toBe(`"gt-fr-${FR_HASH}"`);
    expect(getChunk).toHaveBeenCalledTimes(1);
    expect(getHeader).toHaveBeenCalledTimes(1);
    expect(onCacheMiss).toHaveBeenCalledTimes(1);
    expect(onCacheHit).toHaveBeenCalledTimes(1);
    expect(onCacheHit).toHaveBeenCalledWith(
      expect.objectContaining({
        cacheKey: CACHE_KEY,
        locale: 'fr',
        file: FILE,
      })
    );
  });

  it('shares cache entries across different Host headers', async () => {
    const store = createStore();
    const getChunk = vi.spyOn(store, 'getChunk');
    const cache = new MemoryLruCache();
    const handler = handlerWith({ store, cache });
    const { ctx, flush } = createCtx();

    const first = await handler.handle(
      new Request(`https://a.example${CHUNK_URL}`),
      ctx
    );
    expect(await first?.text()).toBe(SPLICED_SOURCE);
    await flush();

    const second = await handler.handle(
      new Request(`https://b.example${CHUNK_URL}`),
      ctx
    );
    expect(await second?.text()).toBe(SPLICED_SOURCE);
    expect(cache.size).toBe(1);
    expect(getChunk).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['without a buildId', null, null],
    ['with distinct buildIds', 'app-a-build', 'app-b-build'],
    ['with the same buildId', 'release-42', 'release-42'],
  ])(
    'keeps two handlers sharing one cache apart %s',
    async (_label, buildA, buildB) => {
      const cache = new MemoryLruCache();
      const { ctx, flush } = createCtx();
      const handlerFor = (buildId: string | null, body: string) =>
        createGTEdgeHandler({
          manifest: { ...manifest, buildId },
          cache,
          store: new MemoryAssetStore({
            chunks: { [FILE]: `const __gt=["Hello"];\n${body}\n` },
            headers: { [FR_HEADER_FILE]: '["Bonjour"]\n' },
          }),
        });
      const appA = handlerFor(buildA, 'appA();');
      const appB = handlerFor(buildB, 'appB();');

      expect(await (await appA.handle(chunkRequest(), ctx))?.text()).toBe(
        'const __gt=["Bonjour"];\nappA();\n'
      );
      await flush();
      expect(await (await appB.handle(chunkRequest(), ctx))?.text()).toBe(
        'const __gt=["Bonjour"];\nappB();\n'
      );
      await flush();
      expect(await (await appA.handle(chunkRequest(), ctx))?.text()).toBe(
        'const __gt=["Bonjour"];\nappA();\n'
      );
      expect(cache.size).toBe(2);
    }
  );

  it('shares cache entries across handlers with the same cacheNamespace', async () => {
    const cache = new MemoryLruCache();
    const { ctx, flush } = createCtx();
    const store = createStore();
    const getChunk = vi.spyOn(store, 'getChunk');
    const options = {
      manifest: { ...manifest, buildId: 'release-42' },
      cache,
      store,
      cacheNamespace: 'shared',
    };
    await (
      await createGTEdgeHandler(options).handle(chunkRequest(), ctx)
    )?.text();
    await flush();
    const second = await createGTEdgeHandler(options).handle(
      chunkRequest(),
      ctx
    );
    expect(await second?.text()).toBe(SPLICED_SOURCE);
    expect(getChunk).toHaveBeenCalledTimes(1);
    expect(
      await cache.match(`/shared${CHUNK_URL}`, chunkRequest())
    ).toBeInstanceOf(Response);
  });

  it('generates no cache namespace while the handler is created', () => {
    const randomUUID = vi.spyOn(crypto, 'randomUUID');
    try {
      createGTEdgeHandler({ manifest, store: createStore() });
      createGTEdgeHandler({
        manifest,
        store: createStore(),
        cache: new MemoryLruCache(),
        cacheNamespace: 'site',
      });
      createGTEdgeHandler({
        manifest,
        store: createStore(),
        cache: new MemoryLruCache(),
      });
      expect(randomUUID).not.toHaveBeenCalled();
    } finally {
      randomUUID.mockRestore();
    }
  });

  it('generates the fallback namespace on the first request and keeps it', async () => {
    const randomUUID = vi
      .spyOn(crypto, 'randomUUID')
      .mockReturnValue('00000000-0000-4000-8000-000000000001');
    try {
      const cache = new MemoryLruCache();
      const store = createStore();
      const getChunk = vi.spyOn(store, 'getChunk');
      const handler = createGTEdgeHandler({ manifest, store, cache });
      const { ctx, flush } = createCtx();
      expect(await (await handler.handle(chunkRequest(), ctx))?.text()).toBe(
        SPLICED_SOURCE
      );
      await flush();
      expect(await (await handler.handle(chunkRequest(), ctx))?.text()).toBe(
        SPLICED_SOURCE
      );
      expect(randomUUID).toHaveBeenCalledTimes(1);
      expect(getChunk).toHaveBeenCalledTimes(1);
      expect(
        await cache.match(
          `/00000000-0000-4000-8000-000000000001${CHUNK_URL}`,
          chunkRequest()
        )
      ).toBeInstanceOf(Response);
    } finally {
      randomUUID.mockRestore();
    }
  });

  it('never generates a namespace when cacheNamespace is given', async () => {
    const randomUUID = vi.spyOn(crypto, 'randomUUID');
    try {
      const handler = handlerWith({ cache: new MemoryLruCache() });
      const { ctx, flush } = createCtx();
      await (await handler.handle(chunkRequest(), ctx))?.text();
      await flush();
      expect(randomUUID).not.toHaveBeenCalled();
    } finally {
      randomUUID.mockRestore();
    }
  });

  it('answers HEAD with caching enabled without leaving the response branch unread', async () => {
    const cache = new MemoryLruCache();
    const handler = handlerWith({ cache });
    const { ctx, flush } = createCtx();
    const head = await handler.handle(
      chunkRequest(CHUNK_URL, { method: 'HEAD' }),
      ctx
    );
    expect(head?.status).toBe(200);
    expect(head?.body).toBeNull();
    await flush();
    const cached = await cache.match(CACHE_KEY, chunkRequest());
    expect(await cached?.text()).toBe(SPLICED_SOURCE);
  });

  it('answers HEAD from the cache without a body', async () => {
    const cache = new MemoryLruCache();
    const handler = handlerWith({ cache });
    const { ctx, flush } = createCtx();
    await (await handler.handle(chunkRequest(), ctx))?.text();
    await flush();
    const head = await handler.handle(
      chunkRequest(CHUNK_URL, { method: 'HEAD' })
    );
    expect(head?.status).toBe(200);
    expect(head?.body).toBeNull();
    expect(head?.headers.get('etag')).toBe(`"gt-fr-${FR_HASH}"`);
  });

  it('caches the spliced bytes even when the client reads nothing', async () => {
    const cache = new MemoryLruCache();
    const { ctx, flush } = createCtx();
    await handlerWith({ cache }).handle(chunkRequest(), ctx);
    await flush();
    const cached = await cache.match(CACHE_KEY, chunkRequest());
    expect(await cached?.text()).toBe(SPLICED_SOURCE);
  });

  it('treats a throwing cache as a miss and still answers', async () => {
    const onError = vi.fn();
    const cache: CacheStore = {
      match: async () => {
        throw new Error('match failed');
      },
      put: async () => {
        throw new Error('put failed');
      },
    };
    const { ctx, flush } = createCtx();
    const response = await handlerWith({ cache, hooks: { onError } }).handle(
      chunkRequest(),
      ctx
    );
    expect(await response?.text()).toBe(SPLICED_SOURCE);
    await flush();
    expect(
      onError.mock.calls.map(([error]) => (error as Error).message)
    ).toEqual(['match failed', 'put failed']);
  });

  it('schedules WebCacheAdapter writes through ctx.waitUntil', async () => {
    const stored = new Map<string, Response>();
    const webCache: WebCacheLike = {
      match: async (request) => stored.get(request.url)?.clone(),
      put: async (request, response) => {
        stored.set(
          request.url,
          new Response(await response.arrayBuffer(), response)
        );
      },
    };
    const store = createStore();
    const getChunk = vi.spyOn(store, 'getChunk');
    const handler = handlerWith({
      store,
      cache: new WebCacheAdapter(webCache),
    });
    const { ctx, pending, flush } = createCtx();

    expect(await (await handler.handle(chunkRequest(), ctx))?.text()).toBe(
      SPLICED_SOURCE
    );
    expect(pending.length).toBeGreaterThan(0);
    await flush();
    expect([...stored.keys()]).toEqual([
      `https://gt-edge.internal${CACHE_KEY}`,
    ]);

    expect(await (await handler.handle(chunkRequest(), ctx))?.text()).toBe(
      SPLICED_SOURCE
    );
    expect(getChunk).toHaveBeenCalledTimes(1);
  });
});

describe('Ring 2 plugins and hooks', () => {
  it('wraps the store and cache in plugin order', async () => {
    const order: string[] = [];
    const wrapStore =
      (name: string) =>
      (inner: AssetStore): AssetStore => ({
        ...inner,
        getChunk: (path) => {
          order.push(name);
          return inner.getChunk(path);
        },
        getHeader: (path) => inner.getHeader(path),
        getDocument: (path) => inner.getDocument(path),
      });
    const cacheNames: string[] = [];
    const wrapCache =
      (name: string) =>
      (inner: CacheStore): CacheStore => ({
        match: (key, request) => {
          cacheNames.push(name);
          return inner.match(key, request);
        },
        put: (key, response, ctx) => inner.put(key, response, ctx),
      });
    const plugins: GTEdgePlugin[] = [
      { name: 'a', wrapStore: wrapStore('a'), wrapCache: wrapCache('a') },
      { name: 'b', wrapStore: wrapStore('b'), wrapCache: wrapCache('b') },
    ];
    const response = await handlerWith({ plugins }).handle(chunkRequest());
    expect(await response?.text()).toBe(SPLICED_SOURCE);
    expect(order).toEqual(['b', 'a']);
    expect(cacheNames).toEqual(['b', 'a']);
  });

  it('short-circuits on the first onRequest response', async () => {
    const second = vi.fn();
    const response = await handlerWith({
      plugins: [
        {
          name: 'auth',
          onRequest: () => new Response('denied', { status: 401 }),
        },
        { name: 'later', onRequest: second },
      ],
    }).handle(chunkRequest());
    expect(response?.status).toBe(401);
    expect(second).not.toHaveBeenCalled();
  });

  it('runs the hooks shorthand after plugins', async () => {
    const calls: string[] = [];
    await (
      await handlerWith({
        plugins: [
          { name: 'p', onBeforeSplice: () => void calls.push('plugin') },
        ],
        hooks: { onBeforeSplice: () => void calls.push('hooks') },
      }).handle(chunkRequest())
    )?.text();
    expect(calls).toEqual(['plugin', 'hooks']);
  });

  it('reports splice timing in onAfterSplice', async () => {
    const onAfterSplice = vi.fn();
    await (
      await handlerWith({ hooks: { onAfterSplice } }).handle(chunkRequest())
    )?.text();
    expect(onAfterSplice).toHaveBeenCalledWith(
      expect.objectContaining({
        spliced: true,
        locale: 'fr',
        hash: FR_HASH,
        file: FILE,
        headerFile: FR_HEADER_FILE,
        isPrevious: false,
        durationMs: expect.any(Number),
      })
    );
  });

  it('never lets throwing observational hooks break a response', async () => {
    const onError = vi.fn(() => {
      throw new Error('reporter failed');
    });
    const failing = new Error('telemetry failed');
    const handler = handlerWith({
      cache: new MemoryLruCache(),
      plugins: [
        {
          name: 'broken-metrics',
          onBeforeSplice: () => {
            throw failing;
          },
          onAfterSplice: async () => {
            throw failing;
          },
          onCacheMiss: () => {
            throw failing;
          },
          onCacheHit: () => {
            throw failing;
          },
          rewriteHeaders: () => {
            throw failing;
          },
          onError,
        },
      ],
    });
    const { ctx, flush } = createCtx();
    const first = await handler.handle(chunkRequest(), ctx);
    expect(first?.status).toBe(200);
    expect(await first?.text()).toBe(SPLICED_SOURCE);
    await flush();
    const second = await handler.handle(chunkRequest(), ctx);
    expect(await second?.text()).toBe(SPLICED_SOURCE);
    expect(onError).toHaveBeenCalledWith(
      failing,
      expect.objectContaining({ rawTarget: CHUNK_URL })
    );
  });

  it('applies rewriteHeaders to spliced responses', async () => {
    const response = await handlerWith({
      hooks: {
        rewriteHeaders: (headers, event) => {
          if (event.kind === 'chunk' && event.spliced) {
            headers.set('timing-allow-origin', '*');
          }
        },
      },
    }).handle(chunkRequest());
    expect(response?.headers.get('timing-allow-origin')).toBe('*');
  });

  it('answers 500 when a store read throws and reports it', async () => {
    const onError = vi.fn();
    const store = createStore();
    vi.spyOn(store, 'getChunk').mockRejectedValue(new Error('disk failed'));
    const response = await handlerWith({ store, hooks: { onError } }).handle(
      chunkRequest()
    );
    expect(response?.status).toBe(500);
    expect(response?.headers.get('cache-control')).toBe('no-store');
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'disk failed' }),
      expect.anything()
    );
  });
});

describe('Ring 3 primitives', () => {
  it('builds a custom proxy from matchChunkRequest and spliceChunkStream', async () => {
    const store = createStore();
    const proxy = async (request: Request): Promise<Response | null> => {
      const url = new URL(request.url);
      const route = matchChunkRequest(manifest, url.pathname, []);
      if (route.kind !== 'chunk') return null;
      const [chunk, header] = await Promise.all([
        store.getChunk(route.file),
        store.getHeader(route.headerFile),
      ]);
      if (!chunk || header === null) return new Response(null, { status: 404 });
      const { stream, spliced } = await spliceChunkStream(chunk.body, header, {
        headerLocation: manifest.headerLocation,
        onError: 'fallback',
      });
      return new Response(stream, {
        headers: { 'Cache-Control': spliced ? 'immutable' : 'no-store' },
      });
    };
    const response = await proxy(chunkRequest());
    expect(await response?.text()).toBe(SPLICED_SOURCE);
    expect(await proxy(chunkRequest('/assets/other.js'))).toBeNull();
  });
});

describe('MemoryLruCache', () => {
  const request = new Request(ORIGIN);

  it('evicts the least recently used entry by count', async () => {
    const cache = new MemoryLruCache({ maxEntries: 2 });
    await cache.put('a', bytesResponse(1));
    await cache.put('b', bytesResponse(1));
    await cache.match('a', request);
    await cache.put('c', bytesResponse(1));
    expect(cache.size).toBe(2);
    expect(await cache.match('b', request)).toBeUndefined();
    expect(await cache.match('a', request)).toBeInstanceOf(Response);
    expect(await cache.match('c', request)).toBeInstanceOf(Response);
  });

  it('evicts by total bytes', async () => {
    const cache = new MemoryLruCache({ maxBytes: 10 });
    await cache.put('a', bytesResponse(4));
    await cache.put('b', bytesResponse(4));
    await cache.put('c', bytesResponse(4));
    expect(cache.size).toBe(2);
    expect(cache.byteSize).toBe(8);
    expect(await cache.match('a', request)).toBeUndefined();
  });

  it('replaces an existing key without double-counting bytes', async () => {
    const cache = new MemoryLruCache();
    await cache.put('a', bytesResponse(4));
    await cache.put('a', bytesResponse(6));
    expect(cache.size).toBe(1);
    expect(cache.byteSize).toBe(6);
  });

  it.each([
    ['larger than maxBytes', bytesResponse(11)],
    [
      'declared larger than maxBytes',
      bytesResponse(1, { 'content-length': '11' }),
    ],
    ['no-store', bytesResponse(1, { 'cache-control': 'private, no-store' })],
    ['not 200', new Response('missing', { status: 404 })],
  ])('skips a response %s', async (_label, response) => {
    const cache = new MemoryLruCache({ maxBytes: 10 });
    await cache.put('a', response);
    expect(cache.size).toBe(0);
    expect(cache.byteSize).toBe(0);
  });

  it('stops reading an undeclared-length stream once it passes maxBytes', async () => {
    const cancel = vi.fn();
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++;
        controller.enqueue(new Uint8Array(4));
      },
      cancel,
    });
    const cache = new MemoryLruCache({ maxBytes: 10 });
    await cache.put('a', new Response(body));
    expect(pulls).toBe(3);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cache.size).toBe(0);
    expect(cache.byteSize).toBe(0);
  });

  it('caches an undeclared-length stream within maxBytes', async () => {
    const pieces = [new Uint8Array([1, 2]), new Uint8Array([3])];
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        const piece = pieces.shift();
        if (piece) controller.enqueue(piece);
        else controller.close();
      },
    });
    const cache = new MemoryLruCache({ maxBytes: 10 });
    await cache.put('a', new Response(body));
    expect(cache.byteSize).toBe(3);
    const cached = await cache.match('a', request);
    expect([...new Uint8Array(await cached!.arrayBuffer())]).toEqual([1, 2, 3]);
  });

  it('returns a fresh Response on every match', async () => {
    const cache = new MemoryLruCache();
    await cache.put(
      'a',
      new Response('body', { headers: { etag: '"x"', 'x-extra': '1' } })
    );
    const first = await cache.match('a', request);
    const second = await cache.match('a', request);
    expect(first).not.toBe(second);
    expect(await first?.text()).toBe('body');
    expect(await second?.text()).toBe('body');
    expect(second?.headers.get('etag')).toBe('"x"');
    expect(second?.headers.get('x-extra')).toBe('1');
  });

  it('clears all entries', async () => {
    const cache = new MemoryLruCache();
    await cache.put('a', bytesResponse(3));
    cache.clear();
    expect(cache.size).toBe(0);
    expect(cache.byteSize).toBe(0);
  });

  it('defaults to the documented entry limit', async () => {
    const cache = new MemoryLruCache({ maxBytes: Number.MAX_SAFE_INTEGER });
    for (let i = 0; i <= DEFAULT_MEMORY_CACHE_MAX_ENTRIES; i++) {
      await cache.put(String(i), bytesResponse(0));
    }
    expect(cache.size).toBe(DEFAULT_MEMORY_CACHE_MAX_ENTRIES);
  });
});

describe('NoopCache', () => {
  it('never matches', async () => {
    const cache = new NoopCache();
    await cache.put('a', bytesResponse(1));
    expect(await cache.match('a', new Request(ORIGIN))).toBeUndefined();
  });
});

describe('WebCacheAdapter', () => {
  it('passes the response directly to put without creating an unread clone', async () => {
    const put = vi.fn(async (_request: Request, response: Response) => {
      await response.text();
    });
    const adapter = new WebCacheAdapter({ match: async () => undefined, put });
    const original = new Response('payload');
    await adapter.put(`${ORIGIN}/a`, original);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0]![0].url).toBe(`${ORIGIN}/a`);
    expect(put.mock.calls[0]![1]).toBe(original);
    expect(original.bodyUsed).toBe(true);
  });

  it('hands the write to waitUntil when available', async () => {
    let release: () => void = () => undefined;
    const put = vi.fn(
      () => new Promise<void>((resolve) => (release = resolve))
    );
    const adapter = new WebCacheAdapter({ match: async () => undefined, put });
    const { ctx, pending, flush } = createCtx();
    await adapter.put(`${ORIGIN}/a`, new Response('x'), ctx);
    expect(pending).toHaveLength(1);
    release();
    await flush();
  });

  it.each([
    ['rejecting', () => Promise.reject(new Error('quota'))],
    [
      'throwing',
      () => {
        throw new Error('sync');
      },
    ],
  ])('swallows %s cache errors', async (_label, failure) => {
    const adapter = new WebCacheAdapter({
      match: failure as WebCacheLike['match'],
      put: failure as WebCacheLike['put'],
    });
    await expect(adapter.put(`${ORIGIN}/a`, new Response('x'))).resolves.toBe(
      undefined
    );
    await expect(
      adapter.match(`${ORIGIN}/a`, new Request(ORIGIN))
    ).resolves.toBe(undefined);
  });
});

describe('MemoryAssetStore', () => {
  it('serves a fresh stream per call', async () => {
    const store = createStore();
    const first = await store.getChunk(FILE);
    const second = await store.getChunk(FILE);
    expect(first?.body).not.toBe(second?.body);
    expect(await new Response(first?.body).text()).toBe(CHUNK_SOURCE);
    expect(await new Response(second?.body).text()).toBe(CHUNK_SOURCE);
    expect(first?.size).toBe(new TextEncoder().encode(CHUNK_SOURCE).byteLength);
  });

  it('splits streams into streamChunkSize pieces', async () => {
    const store = new MemoryAssetStore(
      { chunks: { '/a.js': 'abcdefg' } },
      { streamChunkSize: 3 }
    );
    const asset = await store.getChunk('/a.js');
    const pieces: string[] = [];
    const decoder = new TextDecoder();
    for await (const piece of asset!
      .body as unknown as AsyncIterable<Uint8Array>) {
      pieces.push(decoder.decode(piece));
    }
    expect(pieces).toEqual(['abc', 'def', 'g']);
  });

  it('returns null for unknown paths', async () => {
    const store = new MemoryAssetStore();
    expect(await store.getChunk('/x')).toBeNull();
    expect(await store.getHeader('/x')).toBeNull();
    expect(await store.getDocument('/x')).toBeNull();
    expect(await store.getFallbackAsset('/x')).toBeNull();
    expect(await store.getText('/x')).toBeNull();
  });
});

describe('FetchAssetStore', () => {
  function fetchStub(...responses: Array<Response | Error>) {
    const calls: Request[] = [];
    const fetchFn = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push(new Request(input, init));
        const next = responses.shift();
        if (!next) throw new Error('no more responses');
        if (next instanceof Error) throw next;
        return next;
      }
    );
    return { calls, fetchFn: fetchFn as unknown as typeof fetch };
  }

  it('sends the loop-prevention header with the internal secret', async () => {
    const { calls, fetchFn } = fetchStub(new Response('code'));
    const store = new FetchAssetStore({
      origin: `${ORIGIN}/`,
      fetch: fetchFn,
      internalSecret: 's3cret',
      headers: { 'x-extra': '1' },
    });
    const asset = await store.getChunk(FILE);
    expect(await new Response(asset?.body).text()).toBe('code');
    expect(calls[0]!.url).toBe(`${ORIGIN}${FILE}`);
    expect(calls[0]!.headers.get(INTERNAL_FETCH_HEADER)).toBe('s3cret');
    expect(calls[0]!.headers.get('x-extra')).toBe('1');
  });

  it('uses a custom internal header name', async () => {
    const { calls, fetchFn } = fetchStub(new Response('[]'));
    await new FetchAssetStore({
      origin: ORIGIN,
      fetch: fetchFn,
      internalSecret: 's3cret',
      internalHeader: 'x-custom-loop',
    }).getHeader(FR_HEADER_FILE);
    expect(calls[0]!.headers.get('x-custom-loop')).toBe('s3cret');
    expect(calls[0]!.headers.get(INTERNAL_FETCH_HEADER)).toBeNull();
  });

  it('omits the internal header without a secret', async () => {
    const { calls, fetchFn } = fetchStub(new Response('[]'));
    await new FetchAssetStore({ origin: ORIGIN, fetch: fetchFn }).getText('/a');
    expect(calls[0]!.headers.get(INTERNAL_FETCH_HEADER)).toBeNull();
  });

  it.each(['text/html; charset=utf-8', 'TEXT/HTML', 'application/xhtml+xml'])(
    'treats a 200 %s SPA fallback as a missing chunk or header',
    async (contentType) => {
      const cancel = vi.fn();
      const html = () => {
        let sent = false;
        return new Response(
          new ReadableStream({
            pull(controller) {
              if (sent) return controller.close();
              sent = true;
              controller.enqueue(new TextEncoder().encode('<!doctype html>'));
            },
            cancel,
          }),
          { headers: { 'content-type': contentType } }
        );
      };
      const { fetchFn } = fetchStub(html(), html(), html());
      const store = new FetchAssetStore({ origin: ORIGIN, fetch: fetchFn });
      expect(await store.getChunk(FILE)).toBeNull();
      expect(await store.getHeader(FR_HEADER_FILE)).toBeNull();
      expect(cancel).toHaveBeenCalledTimes(2);
      const document = await store.getDocument('/index.html');
      expect(await new Response(document?.body).text()).toBe('<!doctype html>');
    }
  );

  it('keeps the internal secret on same-origin redirects only', async () => {
    const { calls, fetchFn } = fetchStub(
      new Response(null, {
        status: 302,
        headers: { location: '/moved/app.js' },
      }),
      new Response(null, {
        status: 307,
        headers: { location: 'https://evil.example/steal.js' },
      }),
      new Response(null, {
        status: 301,
        headers: { location: `${ORIGIN}/final.js` },
      }),
      new Response('code')
    );
    const store = new FetchAssetStore({
      origin: ORIGIN,
      fetch: fetchFn,
      internalSecret: 's3cret',
      internalHeader: 'X-Custom-Loop',
      headers: { 'x-extra': '1' },
    });
    const asset = await store.getChunk(FILE);
    expect(await new Response(asset?.body).text()).toBe('code');
    expect(
      calls.map((call) => [
        call.url,
        call.redirect,
        call.headers.get('x-custom-loop'),
        call.headers.get('x-extra'),
      ])
    ).toEqual([
      [`${ORIGIN}${FILE}`, 'manual', 's3cret', '1'],
      [`${ORIGIN}/moved/app.js`, 'manual', 's3cret', '1'],
      ['https://evil.example/steal.js', 'manual', null, '1'],
      [`${ORIGIN}/final.js`, 'manual', 's3cret', '1'],
    ]);
  });

  it('strips origin-scoped credentials on cross-origin redirects', async () => {
    const { calls, fetchFn } = fetchStub(
      new Response(null, {
        status: 302,
        headers: { location: 'https://cdn.example/app.js' },
      }),
      new Response('code')
    );
    const store = new FetchAssetStore({
      origin: ORIGIN,
      fetch: fetchFn,
      internalSecret: 's3cret',
      headers: {
        Authorization: 'Bearer token',
        'Proxy-Authorization': 'Basic cHJveHk=',
        COOKIE: 'session=1',
        'x-extra': '1',
      },
    });
    const asset = await store.getChunk(FILE);
    expect(await new Response(asset?.body).text()).toBe('code');
    expect(
      calls.map((call) => [
        call.url,
        call.headers.get('authorization'),
        call.headers.get('proxy-authorization'),
        call.headers.get('cookie'),
        call.headers.get(INTERNAL_FETCH_HEADER),
        call.headers.get('x-extra'),
      ])
    ).toEqual([
      [
        `${ORIGIN}${FILE}`,
        'Bearer token',
        'Basic cHJveHk=',
        'session=1',
        's3cret',
        '1',
      ],
      ['https://cdn.example/app.js', null, null, null, null, '1'],
    ]);
  });

  it('stops following redirects after five hops', async () => {
    const redirect = () =>
      new Response(null, { status: 302, headers: { location: '/loop.js' } });
    const { calls, fetchFn } = fetchStub(
      ...Array.from({ length: 6 }, redirect)
    );
    const store = new FetchAssetStore({
      origin: ORIGIN,
      fetch: fetchFn,
      internalSecret: 's3cret',
      retries: 0,
    });
    await expect(store.getChunk(FILE)).rejects.toThrow(/302/);
    expect(calls).toHaveLength(6);
  });

  it('lets fetch follow redirects when no secret is configured', async () => {
    const { calls, fetchFn } = fetchStub(new Response('code'));
    await new FetchAssetStore({ origin: ORIGIN, fetch: fetchFn }).getChunk(
      FILE
    );
    expect(calls[0]!.redirect).toBe('follow');
  });

  it('returns null on 404', async () => {
    const { fetchFn } = fetchStub(new Response('nope', { status: 404 }));
    const store = new FetchAssetStore({ origin: ORIGIN, fetch: fetchFn });
    expect(await store.getChunk(FILE)).toBeNull();
  });

  it.each([
    ['a 503', new Response('busy', { status: 503 })],
    ['a network error', new TypeError('fetch failed')],
  ])('retries after %s', async (_label, failure) => {
    const { calls, fetchFn } = fetchStub(failure, new Response('["Bonjour"]'));
    const store = new FetchAssetStore({
      origin: ORIGIN,
      fetch: fetchFn,
      retryDelayMs: 0,
    });
    expect(await store.getHeader(FR_HEADER_FILE)).toBe('["Bonjour"]');
    expect(calls).toHaveLength(2);
  });

  it('throws once retries are exhausted', async () => {
    const { calls, fetchFn } = fetchStub(
      new Response('', { status: 502 }),
      new Response('', { status: 502 }),
      new Response('', { status: 502 })
    );
    const store = new FetchAssetStore({
      origin: ORIGIN,
      fetch: fetchFn,
      retries: 2,
      retryDelayMs: 0,
    });
    await expect(store.getChunk(FILE)).rejects.toThrow(/502/);
    expect(calls).toHaveLength(3);
  });

  it('does not retry a non-transient status', async () => {
    const { calls, fetchFn } = fetchStub(new Response('', { status: 403 }));
    const store = new FetchAssetStore({
      origin: ORIGIN,
      fetch: fetchFn,
      retryDelayMs: 0,
    });
    await expect(store.getChunk(FILE)).rejects.toThrow(/403/);
    expect(calls).toHaveLength(1);
  });

  it('prevents loops when the handler fetches its own origin', async () => {
    const secret = 's3cret';
    const staticFiles = new Map<string, string>([
      [FILE, CHUNK_SOURCE],
      [FR_HEADER_FILE, '["Bonjour"]'],
    ]);
    const handlerCalls: string[] = [];
    const server = async (request: Request): Promise<Response> => {
      handlerCalls.push(new URL(request.url).pathname);
      const handled = await handler.handle(request);
      if (handled) return handled;
      const body = staticFiles.get(new URL(request.url).pathname);
      return body === undefined
        ? new Response('missing', { status: 404 })
        : new Response(body);
    };
    const store = new FetchAssetStore({
      origin: ORIGIN,
      internalSecret: secret,
      retryDelayMs: 0,
      fetch: ((input: RequestInfo | URL, init?: RequestInit) =>
        server(new Request(input, init))) as typeof fetch,
    });
    const handler = createGTEdgeHandler({
      manifest,
      store,
      internalSecret: secret,
    });

    const response = await server(chunkRequest());
    expect(await response.text()).toBe(SPLICED_SOURCE);
    expect(handlerCalls).toEqual([CHUNK_URL, FILE, FR_HEADER_FILE]);

    const external = await server(chunkRequest(FR_HEADER_FILE));
    expect(external.status).toBe(404);
  });
});
