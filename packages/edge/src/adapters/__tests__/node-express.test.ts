import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import http, { type Server } from 'node:http';
import http2, { type Http2Server } from 'node:http2';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GTSpliceManifestInput } from '../../core/types';
import { defineManifest } from '../../manifest/manifest';
import { MemoryAssetStore } from '../../stores/memoryStore';
import { createExpressMiddleware } from '../express';
import {
  createFsAssetStore,
  createNodeHandler,
  createNodeListener,
} from '../node';

const CHUNK_PATH = '/_gt/fr/frhash01/assets/app-abc123.js';
const ENGLISH_CHUNK =
  'const __gt=["Hello","Goodbye"];\nglobalThis.result = __gt.join("|");\n';

const SOURCE_MAP = '{"version":3,"sources":["app.ts"],"mappings":""}';

const manifest: GTSpliceManifestInput = {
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

let workDir: string;
let root: string;
let outside: string;

async function writeTree(base: string, files: Record<string, string>) {
  for (const [file, contents] of Object.entries(files)) {
    const target = path.join(base, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, contents);
  }
}

beforeAll(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), 'gt-edge-node-'));
  root = path.join(workDir, 'dist');
  outside = path.join(workDir, 'outside');
  await writeTree(root, {
    'assets/app-abc123.js': ENGLISH_CHUNK,
    'assets/app-abc123.js.map': SOURCE_MAP,
    '_gt-headers/fr/frhash01.json': '["Bonjour","Au revoir"]\n',
    '_gt-headers/manifest.json': JSON.stringify(manifest),
    'index.html': '<html></html>',
  });
  await writeTree(outside, { 'secret.txt': 'top secret' });
  await symlink(outside, path.join(root, 'linked-dir'));
  await symlink(
    path.join(outside, 'secret.txt'),
    path.join(root, 'linked-file.txt')
  );
});

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

function listen(server: Server): Promise<string> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve(`http://127.0.0.1:${port}`);
    });
  });
}

function close(server: Server | Http2Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

function rawGet(
  origin: string,
  rawPath: string,
  method = 'GET'
): Promise<{ status: number; body: string }> {
  const { hostname, port } = new URL(origin);
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname, port, path: rawPath, method },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (piece: string) => (body += piece));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      }
    );
    req.on('error', reject);
    req.end();
  });
}

class FakeResponse extends EventEmitter {
  statusCode = 200;
  headersSent = false;
  writableEnded = false;
  destroyed = false;
  ended = false;
  readonly written: Uint8Array[] = [];

  setHeader(): void {}

  write(chunk: Uint8Array): boolean {
    this.headersSent = true;
    this.written.push(chunk);
    return true;
  }

  end(): void {
    this.ended = true;
    this.writableEnded = true;
  }

  destroy(): void {
    this.destroyed = true;
    this.emit('close');
  }
}

function evaluate(source: string): string | undefined {
  const context = vm.createContext({});
  vm.runInContext(source, context);
  return (context as { result?: string }).result;
}

describe('FsAssetStore', () => {
  it('reads files under the root', async () => {
    const store = createFsAssetStore({ root });
    const chunk = await store.getChunk('/assets/app-abc123.js');
    expect(chunk?.size).toBe(ENGLISH_CHUNK.length);
    expect(chunk?.contentType).toBe('text/javascript; charset=utf-8');
    expect(await new Response(chunk?.body).text()).toBe(ENGLISH_CHUNK);
    expect(await store.getHeader('/_gt-headers/fr/frhash01.json')).toBe(
      '["Bonjour","Au revoir"]\n'
    );
  });

  it.each([
    ['a symlinked directory', '/linked-dir/secret.txt'],
    ['a symlinked file', '/linked-file.txt'],
    ['a dot-dot path', '/../outside/secret.txt'],
    ['an encoded-looking traversal', '/assets/../../outside/secret.txt'],
    ['a NUL byte', '/assets/app-abc123.js\0'],
    ['a missing file', '/assets/missing.js'],
    ['a directory', '/assets'],
  ])('refuses %s', async (_label, assetPath) => {
    const store = createFsAssetStore({ root });
    expect(await store.getChunk(assetPath)).toBeNull();
    expect(await store.getHeader(assetPath)).toBeNull();
  });

  it('serves the fallback root only through getFallbackAsset', async () => {
    const store = createFsAssetStore({ root, fallbackRoot: outside });
    expect(await store.getChunk('/secret.txt')).toBeNull();
    const fallback = await store.getFallbackAsset('/secret.txt');
    expect(await new Response(fallback?.body).text()).toBe('top secret');
    expect(
      await createFsAssetStore({ root }).getFallbackAsset('/secret.txt')
    ).toBeNull();
  });
});

describe('createNodeHandler over node:http', () => {
  let server: Server;
  let origin: string;
  const onCacheHit = vi.fn();
  const fallback = vi.fn((_req: unknown, res: http.ServerResponse) => {
    res.statusCode = 418;
    res.end('fallback');
  });

  beforeAll(async () => {
    server = http.createServer(
      createNodeListener(
        { root, cache: 'memory', hooks: { onCacheHit } },
        (req, res) => fallback(req, res as http.ServerResponse)
      )
    );
    origin = await listen(server);
  });

  afterAll(() => close(server));

  it('streams a spliced chunk that executes with translated strings', async () => {
    const response = await fetch(origin + CHUNK_PATH);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=31536000, immutable'
    );
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('vary')).toBeNull();
    expect(evaluate(await response.text())).toBe('Bonjour|Au revoir');
  });

  it('answers a matching If-None-Match with 304', async () => {
    const first = await fetch(origin + CHUNK_PATH);
    await first.arrayBuffer();
    const etag = first.headers.get('etag');
    expect(etag).toBe('"gt-fr-frhash01"');
    const second = await fetch(origin + CHUNK_PATH, {
      headers: { 'if-none-match': etag ?? '' },
    });
    expect(second.status).toBe(304);
    expect(await second.text()).toBe('');
  });

  it("serves repeats from cache: 'memory'", async () => {
    onCacheHit.mockClear();
    const path = '/_gt/fr/frhash01/assets/app-abc123.js?cache=1';
    await (await fetch(origin + path)).text();
    await vi.waitFor(async () => {
      const response = await fetch(origin + path);
      expect(evaluate(await response.text())).toBe('Bonjour|Au revoir');
      expect(onCacheHit).toHaveBeenCalled();
    });
  });

  it('answers HEAD without a body', async () => {
    const response = await fetch(origin + CHUNK_PATH, { method: 'HEAD' });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('');
  });

  it.each([
    '/_gt-headers/manifest.json',
    '/_gt-headers/fr/frhash01.json',
    '//_gt-headers/manifest.json',
    '/%5Fgt-headers/manifest.json',
    '/_GT-HEADERS/manifest.json',
  ])('hides the private headers directory at %s', async (rawPath) => {
    const response = await rawGet(origin, rawPath);
    expect(response.status).toBe(404);
    expect(response.body).not.toContain('Bonjour');
  });

  it.each([
    '/_gt/fr/frhash01/../../_gt-headers/fr/frhash01.json',
    '/_gt/fr/frhash01/assets%2fapp-abc123.js',
    '/_gt/fr/frhash01//assets/app-abc123.js',
  ])('rejects the raw target %s before normalizing it', async (rawPath) => {
    const response = await rawGet(origin, rawPath);
    expect(response.status).toBe(400);
  });

  it.each([
    ['TRACE', '/about', 418],
    ['trace', '/about', 418],
    ['TRACE', '/_gt-headers/manifest.json', 404],
    ['TRACE', '/%5Fgt-headers/fr/frhash01.json', 404],
  ])('answers %s %s without a 500', async (method, rawPath, status) => {
    fallback.mockClear();
    const response = await rawGet(origin, rawPath, method);
    expect(response.status).toBe(status);
    expect(response.body).not.toContain('Bonjour');
    expect(fallback).toHaveBeenCalledTimes(status === 418 ? 1 : 0);
  });

  it('hands unrelated requests to the fallback', async () => {
    fallback.mockClear();
    const response = await fetch(`${origin}/about`);
    expect(response.status).toBe(418);
    expect(await response.text()).toBe('fallback');
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it('returns false for pass-through requests', async () => {
    const handle = createNodeHandler({ root });
    const results: boolean[] = [];
    const passServer = http.createServer((req, res) => {
      void handle(req, res).then((handled) => {
        results.push(handled);
        if (!handled) res.end('next');
      });
    });
    const passOrigin = await listen(passServer);
    try {
      expect(await (await fetch(`${passOrigin}/about`)).text()).toBe('next');
      await (await fetch(passOrigin + CHUNK_PATH)).text();
      expect(results).toEqual([false, true]);
    } finally {
      await close(passServer);
    }
  });

  it.each([
    ['TRACK', '/about', false],
    ['CONNECT', '/about', false],
    ['TRACK', '/_gt-headers/manifest.json', true],
  ])(
    'handles %s %s without building a Fetch Request',
    async (method, url, handled) => {
      const res = new FakeResponse();
      const req = Object.assign(new http.IncomingMessage(null as never), {
        url,
        method,
        headers: { host: 'example.com' },
      });
      expect(await createNodeHandler({ root })(req, res as never)).toBe(
        handled
      );
      expect(res.ended).toBe(handled);
      if (handled) expect(res.statusCode).toBe(404);
    }
  );

  it('cancels a stalled body as soon as the client disconnects', async () => {
    const cancel = vi.fn();
    let sentHeader = false;
    const handle = createNodeHandler({
      manifest: defineManifest(manifest),
      store: new MemoryAssetStore({
        headers: { '/_gt-headers/fr/frhash01.json': '["Bonjour"]' },
      }),
      plugins: [
        {
          name: 'stalled-chunk',
          wrapStore: (store) => ({
            ...store,
            getHeader: (assetPath) => store.getHeader(assetPath),
            getChunk: async () => ({
              body: new ReadableStream<Uint8Array>({
                pull(controller) {
                  if (sentHeader) return new Promise<void>(() => undefined);
                  sentHeader = true;
                  controller.enqueue(
                    new TextEncoder().encode('const __gt=["Hello"];\n')
                  );
                },
                cancel,
              }),
            }),
          }),
        },
      ],
    });
    const res = new FakeResponse();
    const req = Object.assign(new http.IncomingMessage(null as never), {
      url: CHUNK_PATH,
      method: 'GET',
      headers: { host: 'example.com' },
    });
    const done = handle(req, res as never);
    await vi.waitFor(() =>
      expect(Buffer.concat(res.written).toString()).toBe(
        'const __gt=["Bonjour"];\n'
      )
    );
    res.destroy();
    await vi.waitFor(() => expect(cancel).toHaveBeenCalledTimes(1));
    expect(await done).toBe(true);
    expect(res.ended).toBe(false);
    expect(res.listenerCount('close')).toBe(0);
  });

  it('needs a root or a store', () => {
    expect(() => createNodeHandler({})).toThrow(/root/);
  });
});

describe('createNodeListener over node:http2', () => {
  let server: Http2Server;
  let origin: string;

  beforeAll(async () => {
    server = http2.createServer(createNodeListener({ root }));
    origin = await new Promise<string>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address() as AddressInfo;
        resolve(`http://127.0.0.1:${port}`);
      });
    });
  });

  afterAll(() => close(server));

  function h2Get(requestPath: string): Promise<{
    status: number;
    headers: http2.IncomingHttpHeaders;
    body: string;
  }> {
    return new Promise((resolve, reject) => {
      const client = http2.connect(origin);
      client.on('error', reject);
      const req = client.request({ ':path': requestPath });
      let headers: http2.IncomingHttpHeaders = {};
      let body = '';
      req.setEncoding('utf8');
      req.on('response', (incoming) => (headers = incoming));
      req.on('data', (piece: string) => (body += piece));
      req.on('end', () => {
        client.close();
        resolve({ status: Number(headers[':status']), headers, body });
      });
      req.on('error', reject);
      req.end();
    });
  }

  it('serves a spliced chunk over HTTP/2', async () => {
    const response = await h2Get(CHUNK_PATH);
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe(
      'public, max-age=31536000, immutable'
    );
    expect(response.headers.connection).toBeUndefined();
    expect(evaluate(response.body)).toBe('Bonjour|Au revoir');
  });

  it('hides private headers and 404s pass-through without a fallback', async () => {
    expect((await h2Get('/_gt-headers/manifest.json')).status).toBe(404);
    expect((await h2Get('/about')).status).toBe(404);
  });
});

describe('createExpressMiddleware with Express 5', () => {
  let server: Server;
  let origin: string;

  beforeAll(async () => {
    const app = express();
    app.use(createExpressMiddleware({ root }));
    app.use(express.static(root));
    app.use((_req, res) => {
      res.status(404).send('express 404');
    });
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    origin = `http://127.0.0.1:${port}`;
  });

  afterAll(() => close(server));

  it('splices localized chunks ahead of express.static', async () => {
    const response = await fetch(origin + CHUNK_PATH);
    expect(response.status).toBe(200);
    expect(evaluate(await response.text())).toBe('Bonjour|Au revoir');
  });

  it('lets express.static serve the default-locale chunk', async () => {
    const response = await fetch(`${origin}/assets/app-abc123.js`);
    expect(response.status).toBe(200);
    expect(evaluate(await response.text())).toBe('Hello|Goodbye');
  });

  it('keeps the private headers directory hidden from express.static', async () => {
    const response = await rawGet(origin, '/_gt-headers/manifest.json');
    expect(response.status).toBe(404);
    expect(response.body).not.toContain('frhash01');
  });

  it('validates the raw target Express received', async () => {
    const response = await rawGet(
      origin,
      '/_gt/fr/frhash01/../frhash01/assets/app-abc123.js'
    );
    expect(response.status).toBe(400);
  });

  it('calls next() for unrelated requests', async () => {
    const response = await fetch(`${origin}/nothing-here`);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('express 404');
  });

  it('routes mount-relative paths and hides private headers when mounted', async () => {
    const app = express();
    app.use('/app', createExpressMiddleware({ root }));
    app.use('/app', express.static(root));
    const mounted = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => mounted.once('listening', resolve));
    const { port } = mounted.address() as AddressInfo;
    const mountedOrigin = `http://127.0.0.1:${port}`;
    try {
      for (const rawPath of [
        '/app/_gt-headers/manifest.json',
        '/app/%5Fgt-headers/fr/frhash01.json',
      ]) {
        const hidden = await rawGet(mountedOrigin, rawPath);
        expect(hidden.status).toBe(404);
        expect(hidden.body).not.toContain('frhash01');
        expect(hidden.body).not.toContain('Bonjour');
      }
      const chunk = await fetch(`${mountedOrigin}/app${CHUNK_PATH}`);
      expect(chunk.status).toBe(200);
      expect(evaluate(await chunk.text())).toBe('Bonjour|Au revoir');
      const invalid = await rawGet(
        mountedOrigin,
        '/app/_gt/fr/frhash01/../frhash01/assets/app-abc123.js'
      );
      expect(invalid.status).toBe(400);

      for (const [target, location] of [
        [
          '/app/_gt/fr/frhash01/assets/app-abc123.js.map',
          '/app/assets/app-abc123.js.map',
        ],
        ['/app/_gt/fr/stalehash/assets/app-abc123.js', `/app${CHUNK_PATH}`],
      ] as const) {
        const redirect = await fetch(mountedOrigin + target, {
          redirect: 'manual',
        });
        expect(redirect.status).toBe(302);
        expect(redirect.headers.get('location')).toBe(location);
      }
      const map = await fetch(
        `${mountedOrigin}/app/_gt/fr/frhash01/assets/app-abc123.js.map`
      );
      expect(map.status).toBe(200);
      expect(await map.text()).toBe(SOURCE_MAP);
      const stale = await fetch(
        `${mountedOrigin}/app/_gt/fr/stalehash/assets/app-abc123.js`
      );
      expect(stale.status).toBe(200);
      expect(evaluate(await stale.text())).toBe('Bonjour|Au revoir');
    } finally {
      await close(mounted);
    }
  });

  async function withMountedApp(
    mountPath: string,
    options: Parameters<typeof createExpressMiddleware>[0],
    run: (mountedOrigin: string) => Promise<void>
  ): Promise<void> {
    const app = express();
    app.use(mountPath, createExpressMiddleware(options));
    app.use(mountPath, express.static(root));
    const mounted = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => mounted.once('listening', resolve));
    const { port } = mounted.address() as AddressInfo;
    try {
      await run(`http://127.0.0.1:${port}`);
    } finally {
      await close(mounted);
    }
  }

  it('prefixes its redirects with a mount path that matches the chunk directory', async () => {
    await withMountedApp('/assets', { root }, async (mountedOrigin) => {
      for (const [target, location] of [
        [
          '/assets/_gt/fr/frhash01/assets/app-abc123.js.map',
          '/assets/assets/app-abc123.js.map',
        ],
        [
          '/assets/_gt/fr/stalehash/assets/app-abc123.js',
          `/assets${CHUNK_PATH}`,
        ],
      ] as const) {
        const redirect = await fetch(mountedOrigin + target, {
          redirect: 'manual',
        });
        expect(redirect.status).toBe(302);
        expect(redirect.headers.get('location')).toBe(location);
      }
      const map = await fetch(
        `${mountedOrigin}/assets/_gt/fr/frhash01/assets/app-abc123.js.map`
      );
      expect(map.status).toBe(200);
      expect(await map.text()).toBe(SOURCE_MAP);
    });
  });

  it('leaves redirects from application hooks as written when mounted', async () => {
    await withMountedApp(
      '/app',
      {
        root,
        hooks: {
          onRequest: ({ url }) =>
            url.pathname === '/private'
              ? new Response(null, {
                  status: 302,
                  headers: { Location: '/login' },
                })
              : undefined,
        },
      },
      async (mountedOrigin) => {
        const redirect = await fetch(`${mountedOrigin}/app/private`, {
          redirect: 'manual',
        });
        expect(redirect.status).toBe(302);
        expect(redirect.headers.get('location')).toBe('/login');
      }
    );
  });

  it('leaves redirects unprefixed when mounted at the root', async () => {
    const redirect = await fetch(
      `${origin}/_gt/fr/stalehash/assets/app-abc123.js`,
      { redirect: 'manual' }
    );
    expect(redirect.status).toBe(302);
    expect(redirect.headers.get('location')).toBe(CHUNK_PATH);
  });

  it('takes the raw mount-relative target from originalUrl', async () => {
    const middleware = createExpressMiddleware({ root });
    const res = new FakeResponse();
    const next = vi.fn();
    const req = Object.assign(new http.IncomingMessage(null as never), {
      url: '/_gt-headers/manifest.json',
      originalUrl: '/app/_gt-headers/manifest.json',
      baseUrl: '/app',
      method: 'GET',
      headers: { host: 'example.com' },
    });
    middleware(req, res as never, next);
    await vi.waitFor(() => expect(res.ended).toBe(true));
    expect(res.statusCode).toBe(404);
    expect(next).not.toHaveBeenCalled();
  });

  it('forwards unexpected errors to next(err)', async () => {
    const failure = new Error('socket exploded');
    const middleware = createExpressMiddleware({ root });
    const next = vi.fn();
    const req = Object.assign(new http.IncomingMessage(null as never), {
      url: CHUNK_PATH,
      method: 'GET',
      headers: { host: 'example.com' },
    });
    const res = {
      statusCode: 200,
      headersSent: false,
      writableEnded: false,
      destroyed: false,
      setHeader() {
        throw failure;
      },
    };
    middleware(req, res as never, next);
    await vi.waitFor(() => expect(next).toHaveBeenCalledTimes(1));
    expect(next).toHaveBeenCalledWith(failure);
  });
});
