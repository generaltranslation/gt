import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GTSpliceManifestInput } from '../../core/types';
import { defineManifest } from '../../manifest/manifest';
import {
  createCloudflareAssetsStore,
  createCloudflareHandler,
  type CloudflareR2BucketLike,
  type CloudflareR2ObjectLike,
} from '../cloudflare';

const ORIGIN = 'https://app.example.com';
const CHUNK_PATH = '/_gt/fr/frhash01/assets/app-abc123.js';
const OLD_CHUNK_PATH = '/_gt/fr/frhash00/assets/app-old000.js';

const currentManifest: GTSpliceManifestInput = {
  version: 1,
  defaultLocale: 'en',
  locales: ['en', 'fr'],
  chunks: {
    '/assets/app-abc123.js': {
      locales: {
        fr: { hash: 'frhash01', headerFile: '/_gt-headers/fr/frhash01.json' },
      },
    },
  },
};

const previousManifest = defineManifest({
  ...currentManifest,
  chunks: {
    '/assets/app-old000.js': {
      locales: {
        fr: { hash: 'frhash00', headerFile: '/_gt-headers/fr/frhash00.json' },
      },
    },
  },
});

const chunkSource = (english: string[]) =>
  `const __gt=${JSON.stringify(english)};\nglobalThis.result = __gt.join("|");\n`;

function createAssets(files: Record<string, string>) {
  const requests: string[] = [];
  const fetch = vi.fn(async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url);
    requests.push(pathname);
    const body = files[pathname];
    if (body === undefined) return new Response('missing', { status: 404 });
    const contentType = pathname.endsWith('.html')
      ? 'text/html'
      : pathname.endsWith('.json')
        ? 'application/json'
        : 'text/javascript';
    return new Response(body, { headers: { 'content-type': contentType } });
  });
  return { fetch, requests };
}

const deployFiles = {
  '/assets/app-abc123.js': chunkSource(['Hello', 'Goodbye']),
  '/_gt-headers/fr/frhash01.json': '["Bonjour","Au revoir"]\n',
  '/_gt-headers/manifest.json': JSON.stringify(currentManifest),
  '/favicon.ico': 'icon',
};

function createR2(objects: Record<string, string>) {
  const keys: string[] = [];
  const bucket: CloudflareR2BucketLike = {
    async get(key): Promise<CloudflareR2ObjectLike | null> {
      keys.push(key);
      const body = objects[key];
      if (body === undefined) return null;
      return {
        body: new Response(body).body as ReadableStream<Uint8Array>,
        size: body.length,
        httpEtag: `"${key}"`,
      };
    },
  };
  return { bucket, keys };
}

function createWebCache() {
  const entries = new Map<string, Response>();
  return {
    entries,
    async match(request: Request) {
      return entries.get(request.url)?.clone();
    },
    async put(request: Request, response: Response) {
      entries.set(
        request.url,
        new Response(await response.arrayBuffer(), response)
      );
    },
  };
}

function createCtx() {
  const pending: Promise<unknown>[] = [];
  return {
    pending,
    waitUntil: vi.fn((promise: Promise<unknown>) => {
      pending.push(promise);
    }),
    settle: () => Promise.all(pending),
  };
}

function evaluate(source: string): string | undefined {
  const context = vm.createContext({});
  vm.runInContext(source, context);
  return (context as { result?: string }).result;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createCloudflareHandler', () => {
  it('splices chunks from the ASSETS binding', async () => {
    const assets = createAssets(deployFiles);
    const worker = createCloudflareHandler({ cache: false });
    const response = await worker.fetch(new Request(ORIGIN + CHUNK_PATH), {
      ASSETS: assets,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('cdn-cache-control')).toBe(
      'public, max-age=31536000, immutable'
    );
    expect(evaluate(await response.text())).toBe('Bonjour|Au revoir');
    expect(assets.requests).toContain('/_gt-headers/fr/frhash01.json');
  });

  it('caches in caches.default through ctx.waitUntil and serves hits', async () => {
    const webCache = createWebCache();
    vi.stubGlobal('caches', { default: webCache });
    const assets = createAssets(deployFiles);
    const onCacheHit = vi.fn();
    const onCacheMiss = vi.fn();
    const worker = createCloudflareHandler({
      cacheNamespace: 'site',
      hooks: { onCacheHit, onCacheMiss },
    });
    const env = { ASSETS: assets };

    const ctx = createCtx();
    const miss = await worker.fetch(new Request(ORIGIN + CHUNK_PATH), env, ctx);
    expect(evaluate(await miss.text())).toBe('Bonjour|Au revoir');
    await ctx.settle();
    expect(ctx.waitUntil).toHaveBeenCalled();
    expect(onCacheMiss).toHaveBeenCalledTimes(1);
    expect([...webCache.entries.keys()]).toEqual([
      `https://gt-edge.internal/site${CHUNK_PATH}`,
    ]);

    const chunkReads = assets.requests.filter(
      (path) => path === '/assets/app-abc123.js'
    ).length;
    const hit = await worker.fetch(
      new Request(`${ORIGIN}${CHUNK_PATH}?bust=1`),
      env,
      createCtx()
    );
    expect(evaluate(await hit.text())).toBe('Bonjour|Au revoir');
    expect(onCacheHit).toHaveBeenCalledTimes(1);
    expect(
      assets.requests.filter((path) => path === '/assets/app-abc123.js')
    ).toHaveLength(chunkReads);
  });

  it('runs without caches.default', async () => {
    vi.stubGlobal('caches', undefined);
    const worker = createCloudflareHandler();
    const response = await worker.fetch(new Request(ORIGIN + CHUNK_PATH), {
      ASSETS: createAssets(deployFiles),
    });
    expect(evaluate(await response.text())).toBe('Bonjour|Au revoir');
  });

  it('splices old-deploy chunks and headers from the R2 archive', async () => {
    const assets = createAssets(deployFiles);
    const r2 = createR2({
      'archive/assets/app-old000.js': chunkSource(['Old hello', 'Old bye']),
      'archive/_gt-headers/fr/frhash00.json': '["Vieux bonjour","Vieil adieu"]',
    });
    const worker = createCloudflareHandler({
      cache: false,
      r2Binding: 'BUILD_ARCHIVE',
      r2Prefix: '/archive/',
      previousManifests: [previousManifest],
    });
    const response = await worker.fetch(new Request(ORIGIN + OLD_CHUNK_PATH), {
      ASSETS: assets,
      BUILD_ARCHIVE: r2.bucket,
    });
    expect(response.status).toBe(200);
    expect(evaluate(await response.text())).toBe('Vieux bonjour|Vieil adieu');
    expect(r2.keys).toEqual([
      'archive/assets/app-old000.js',
      'archive/_gt-headers/fr/frhash00.json',
    ]);
  });

  it('falls back to the untranslated chunk without caching when no header exists', async () => {
    const worker = createCloudflareHandler({
      cache: false,
      r2Binding: 'BUILD_ARCHIVE',
      previousManifests: [previousManifest],
    });
    const r2 = createR2({ 'assets/app-old000.js': chunkSource(['Old']) });
    const response = await worker.fetch(new Request(ORIGIN + OLD_CHUNK_PATH), {
      ASSETS: createAssets(deployFiles),
      BUILD_ARCHIVE: r2.bucket,
    });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-gt-edge')).toBe('fallback');
    expect(evaluate(await response.text())).toBe('Old');
  });

  it.each([
    ['GET', '/_gt-headers/manifest.json'],
    ['HEAD', '/_gt-headers/fr/frhash01.json'],
    ['POST', '/_gt-headers/fr/frhash01.json'],
    ['GET', '/%5Fgt-headers/manifest.json'],
  ])('returns 404 for %s %s', async (method, path) => {
    const assets = createAssets(deployFiles);
    const worker = createCloudflareHandler({ cache: false });
    const response = await worker.fetch(
      new Request(ORIGIN + path, { method }),
      { ASSETS: assets }
    );
    expect(response.status).toBe(404);
    const body = await response.text();
    expect(body).not.toContain('Bonjour');
    expect(body).not.toContain('frhash01');
  });

  it('forwards pass-through requests to the ASSETS binding', async () => {
    const assets = createAssets(deployFiles);
    const worker = createCloudflareHandler({ cache: false });
    const request = new Request(`${ORIGIN}/favicon.ico`);
    const response = await worker.fetch(request, { ASSETS: assets });
    expect(await response.text()).toBe('icon');
    expect(assets.fetch).toHaveBeenLastCalledWith(request);
  });

  it('uses a custom assets binding name', async () => {
    const worker = createCloudflareHandler({
      cache: false,
      assetsBinding: 'STATIC',
    });
    const response = await worker.fetch(new Request(ORIGIN + CHUNK_PATH), {
      STATIC: createAssets(deployFiles),
    });
    expect(evaluate(await response.text())).toBe('Bonjour|Au revoir');
  });

  it('reports a missing assets binding', async () => {
    const worker = createCloudflareHandler({ cache: false });
    await expect(
      worker.fetch(new Request(ORIGIN + CHUNK_PATH), {})
    ).rejects.toThrow(/ASSETS/);
  });
});

describe('Cloudflare routing with run_worker_first', () => {
  type RunWorkerFirst = boolean | string[];

  function runsWorkerFirst(config: RunWorkerFirst, pathname: string) {
    if (typeof config === 'boolean') return config;
    return config.some((pattern) =>
      pattern.endsWith('/*')
        ? pathname.startsWith(pattern.slice(0, -1))
        : pathname === pattern
    );
  }

  function deployWorker(runWorkerFirst: RunWorkerFirst) {
    const assets = createAssets(deployFiles);
    const worker = createCloudflareHandler({ cache: false });
    const route = async (request: Request): Promise<Response> => {
      const { pathname } = new URL(request.url);
      if (!runsWorkerFirst(runWorkerFirst, pathname)) {
        const asset = await assets.fetch(request);
        if (asset.status !== 404) return asset;
      }
      return worker.fetch(request, { ASSETS: assets });
    };
    return { assets, route };
  }

  it.each<[string, RunWorkerFirst]>([
    ['true', true],
    ['GT routes', ['/_gt/*', '/_gt-headers/*']],
  ])(
    'hides private headers while the Worker reads them through env.ASSETS with run_worker_first: %s',
    async (_label, runWorkerFirst) => {
      const { assets, route } = deployWorker(runWorkerFirst);
      const manifest = await route(
        new Request(`${ORIGIN}/_gt-headers/manifest.json`)
      );
      expect(manifest.status).toBe(404);
      expect(await manifest.text()).not.toContain('frhash01');
      const header = await route(
        new Request(`${ORIGIN}/_gt-headers/fr/frhash01.json`)
      );
      expect(header.status).toBe(404);
      expect(await header.text()).not.toContain('Bonjour');

      const chunk = await route(new Request(ORIGIN + CHUNK_PATH));
      expect(evaluate(await chunk.text())).toBe('Bonjour|Au revoir');
      expect(assets.requests).toEqual(
        expect.arrayContaining([
          '/_gt-headers/manifest.json',
          '/_gt-headers/fr/frhash01.json',
        ])
      );
      const favicon = await route(new Request(`${ORIGIN}/favicon.ico`));
      expect(await favicon.text()).toBe('icon');
    }
  );

  it('exposes the headers directory when assets are served before the Worker', async () => {
    const { route } = deployWorker(false);
    const manifest = await route(
      new Request(`${ORIGIN}/_gt-headers/manifest.json`)
    );
    expect(manifest.status).toBe(200);
    expect(await manifest.text()).toContain('frhash01');
  });
});

describe('CloudflareAssetsStore', () => {
  it('refuses HTML served for a missing chunk or header', async () => {
    const store = createCloudflareAssetsStore({
      assets: {
        fetch: async () =>
          new Response('<html></html>', {
            headers: { 'content-type': 'text/html; charset=utf-8' },
          }),
      },
    });
    expect(await store.getChunk('/assets/missing.js')).toBeNull();
    expect(await store.getHeader('/_gt-headers/fr/missing.json')).toBeNull();
    expect(await store.getDocument('/index.html')).not.toBeNull();
  });

  it('follows same-origin asset redirects for documents', async () => {
    const store = createCloudflareAssetsStore({
      assets: {
        fetch: async (request) =>
          new URL(request.url).pathname === '/index.html'
            ? new Response(null, { status: 307, headers: { location: '/' } })
            : new Response('<html>root</html>', {
                headers: { 'content-type': 'text/html' },
              }),
      },
    });
    const document = await store.getDocument('/index.html');
    expect(await new Response(document?.body).text()).toBe('<html>root</html>');
  });

  it('reads the R2 archive only through getFallbackAsset', async () => {
    const r2 = createR2({ '_gt-headers/fr/old.json': '["x"]' });
    const store = createCloudflareAssetsStore({
      assets: createAssets({}),
      r2: r2.bucket,
    });
    expect(await store.getHeader('/_gt-headers/fr/old.json')).toBeNull();
    const archived = await store.getFallbackAsset('/_gt-headers/fr/old.json');
    expect(archived?.etag).toBe('"_gt-headers/fr/old.json"');
    expect(await new Response(archived?.body).text()).toBe('["x"]');
  });
});
