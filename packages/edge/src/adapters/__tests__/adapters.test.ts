import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCloudflareHandler } from '../../cloudflare.js';
import {
  createGTEdgeHandler,
  defineManifest,
  MemoryAssetStore,
} from '../../index.js';
import { createNodeHandler } from '../../node.js';
import {
  createFsAssetStore,
  gtEdgeVitePlugin,
  type ViteConnectMiddleware,
} from '../../vite.js';

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

const sampleManifest = defineManifest({
  defaultLocale: 'en',
  locales: ['en', 'es'],
  documents: { en: '/index.html', es: '/_gt/docs/es/index.html' },
  chunks: {
    '/assets/app.js': {
      id: 'app',
      slots: 1,
      locales: {
        en: { hash: 'en111111', headerFile: '/_gt/headers/en/app.json' },
        es: { hash: 'es222222', headerFile: '/_gt/headers/es/app.json' },
      },
    },
  },
});

async function startServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void
) {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('Node & Express adapter', () => {
  it('serves spliced chunks, /_gt/switch, documents, and passes through static routes', async () => {
    const store = new MemoryAssetStore({
      '/index.html': '<html lang="en"></html>',
      '/_gt/docs/es/index.html': '<html lang="es"></html>',
      '/assets/app.js': 'const __gt=__gtM("app",["Hello"]);',
      '/_gt/headers/es/app.json': '["Hola"]',
    });
    const edge = createGTEdgeHandler({ manifest: sampleManifest, store });
    const middleware = createNodeHandler(edge);

    const server = await startServer((req, res) => {
      void middleware(req, res, (err) => {
        if (err) {
          res.statusCode = 500;
          res.end('err');
          return;
        }
        res.statusCode = 200;
        res.end('passthrough');
      });
    });

    try {
      const chunk = await fetch(
        `${server.baseUrl}/_gt/es/es222222/assets/app.js`
      );
      expect(chunk.status).toBe(200);
      expect(await chunk.text()).toBe('const __gt=__gtM("app",["Hola"]);');

      const sw = await fetch(
        `${server.baseUrl}/_gt/switch?locale=es&chunks=app`
      );
      expect(sw.status).toBe(200);
      expect(await sw.json()).toEqual({ chunks: { app: ['Hola'] } });

      const doc = await fetch(`${server.baseUrl}/`, {
        headers: {
          accept: 'text/html',
          cookie: 'generaltranslation.locale=es',
        },
      });
      expect(doc.status).toBe(200);
      expect(await doc.text()).toBe('<html lang="es"></html>');

      const blocked = await fetch(`${server.baseUrl}/_gt/headers/es/app.json`);
      expect(blocked.status).toBe(404);

      const passthrough = await fetch(`${server.baseUrl}/favicon.ico`);
      expect(passthrough.status).toBe(200);
      expect(await passthrough.text()).toBe('passthrough');
    } finally {
      await server.close();
    }
  });

  it('waits for drain on backpressure, cancels on disconnect, and destroys hung streams on mid-body error', async () => {
    const encoder = new TextEncoder();

    // 1. Backpressure: wait for drain before pulling second chunk
    let pulls = 0;
    const backpressureStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++;
        if (pulls === 1) controller.enqueue(encoder.encode('chunk-1'));
        else if (pulls === 2) controller.enqueue(encoder.encode('chunk-2'));
        else controller.close();
      },
    });
    const bpHandler = createNodeHandler({
      handle: async () => new Response(backpressureStream, { status: 200 }),
    });
    const bpEmitter = new EventEmitter();
    const bpChunks: string[] = [];
    let bpEnded = false;
    let firstWrite = true;
    const bpRes = {
      statusCode: 0,
      headersSent: false,
      destroyed: false,
      writableEnded: false,
      setHeader() {},
      write(chunk: Uint8Array) {
        bpRes.headersSent = true;
        bpChunks.push(new TextDecoder().decode(chunk));
        if (firstWrite) {
          firstWrite = false;
          return false;
        }
        return true;
      },
      end() {
        bpEnded = true;
        bpRes.writableEnded = true;
      },
      once: bpEmitter.once.bind(bpEmitter),
      off: bpEmitter.off.bind(bpEmitter),
    };
    const bpDone = bpHandler({ method: 'GET', url: '/', headers: {} }, bpRes);
    await new Promise((r) => setTimeout(r, 20));
    expect(bpChunks).toEqual(['chunk-1']);
    expect(bpEnded).toBe(false);
    bpEmitter.emit('drain');
    await bpDone;
    expect(bpChunks).toEqual(['chunk-1', 'chunk-2']);
    expect(bpEnded).toBe(true);

    // 2. Client disconnect cancels reader
    let cancelled = false;
    const disconnectStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('first'));
      },
      cancel() {
        cancelled = true;
      },
    });
    const dcHandler = createNodeHandler({
      handle: async () => new Response(disconnectStream, { status: 200 }),
    });
    const dcEmitter = new EventEmitter();
    const dcRes = {
      statusCode: 0,
      headersSent: false,
      destroyed: false,
      writableEnded: false,
      setHeader() {},
      write() {
        dcRes.headersSent = true;
        return false;
      },
      end() {
        dcRes.writableEnded = true;
      },
      once: dcEmitter.once.bind(dcEmitter),
      off: dcEmitter.off.bind(dcEmitter),
    };
    const dcDone = dcHandler({ method: 'GET', url: '/', headers: {} }, dcRes);
    await new Promise((r) => setTimeout(r, 20));
    dcRes.destroyed = true;
    dcEmitter.emit('close');
    await dcDone;
    expect(cancelled).toBe(true);

    // 3. Mid-stream failure after headersSent destroys response and cancels reader
    let errorCount = 0;
    const failingStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        errorCount++;
        if (errorCount === 1) controller.enqueue(encoder.encode('partial'));
        else controller.error(new Error('stream boom'));
      },
    });
    const failHandler = createNodeHandler({
      handle: async () => new Response(failingStream, { status: 200 }),
    });
    let destroyed = false;
    const failRes = {
      statusCode: 0,
      headersSent: false,
      destroyed: false,
      writableEnded: false,
      setHeader() {},
      write() {
        failRes.headersSent = true;
        return true;
      },
      end() {
        failRes.writableEnded = true;
      },
      destroy() {
        destroyed = true;
        failRes.destroyed = true;
      },
    };
    await failHandler({ method: 'GET', url: '/', headers: {} }, failRes);
    expect(destroyed).toBe(true);
  });
});

describe('Vite preview plugin & FsAssetStore', () => {
  it('serves built dist assets via configurePreviewServer and blocks symlink escapes', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'gt-edge-vite-'));
    tempDirs.push(root);
    const distDir = path.join(root, 'dist');
    const outsideFile = path.join(root, 'secret.txt');
    await writeFile(outsideFile, 'top-secret');
    await mkdir(path.join(distDir, 'assets'), { recursive: true });
    await mkdir(path.join(distDir, '_gt/headers/es'), { recursive: true });
    await mkdir(path.join(distDir, '_gt/docs/es'), { recursive: true });
    await writeFile(
      path.join(distDir, 'index.html'),
      '<html lang="en"></html>'
    );
    await writeFile(
      path.join(distDir, '_gt/docs/es/index.html'),
      '<html lang="es"></html>'
    );
    await writeFile(
      path.join(distDir, 'assets/app.js'),
      'const __gt=__gtM("app",["Hello"]);'
    );
    await writeFile(path.join(distDir, '_gt/headers/es/app.json'), '["Hola"]');
    await writeFile(
      path.join(distDir, '_gt/headers/manifest.json'),
      JSON.stringify(sampleManifest)
    );
    await symlink(outsideFile, path.join(distDir, 'escape.txt'));

    const fsStore = createFsAssetStore(distDir);
    expect(await fsStore.get('/../secret.txt')).toBeNull();
    expect(await fsStore.get('/escape.txt')).toBeNull();

    let registered: ViteConnectMiddleware | undefined;
    const plugin = gtEdgeVitePlugin();
    plugin.configResolved({ root, build: { outDir: 'dist' } });
    plugin.configurePreviewServer({
      middlewares: {
        use(mw) {
          registered = mw;
        },
      },
    });
    expect(registered).toBeDefined();

    const server = await startServer((req, res) => {
      registered!(req, res, () => {
        res.statusCode = 404;
        res.end('fallthrough');
      });
    });

    try {
      const chunk = await fetch(
        `${server.baseUrl}/_gt/es/es222222/assets/app.js`
      );
      expect(chunk.status).toBe(200);
      expect(await chunk.text()).toBe('const __gt=__gtM("app",["Hola"]);');

      const doc = await fetch(`${server.baseUrl}/dashboard`, {
        headers: { accept: 'text/html', 'accept-language': 'es' },
      });
      expect(doc.status).toBe(200);
      expect(await doc.text()).toBe('<html lang="es"></html>');
    } finally {
      await server.close();
    }
  });

  it('retries failed Vite manifest loads and shares concurrent manifest loads', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'gt-edge-vite-retry-'));
    tempDirs.push(root);
    const distDir = path.join(root, 'dist');
    await mkdir(path.join(distDir, 'assets'), { recursive: true });
    await mkdir(path.join(distDir, '_gt/headers/es'), { recursive: true });
    await writeFile(
      path.join(distDir, 'assets/app.js'),
      'const __gt=__gtM("app",["Hello"]);'
    );
    await writeFile(path.join(distDir, '_gt/headers/es/app.json'), '["Hola"]');

    let registered: ViteConnectMiddleware | undefined;
    const plugin = gtEdgeVitePlugin({ outDir: distDir });
    plugin.configurePreviewServer({
      middlewares: {
        use(mw) {
          registered = mw;
        },
      },
    });
    const server = await startServer((req, res) => {
      registered!(req, res, (err) => {
        res.statusCode = err ? 500 : 404;
        res.end(err ? 'manifest-error' : 'fallthrough');
      });
    });

    try {
      const failed = await fetch(
        `${server.baseUrl}/_gt/es/es222222/assets/app.js`
      );
      expect(failed.status).toBe(500);

      await writeFile(
        path.join(distDir, '_gt/headers/manifest.json'),
        JSON.stringify(sampleManifest)
      );

      const [r1, r2] = await Promise.all([
        fetch(`${server.baseUrl}/_gt/es/es222222/assets/app.js`),
        fetch(`${server.baseUrl}/_gt/es/es222222/assets/app.js`),
      ]);
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(await r1.text()).toBe('const __gt=__gtM("app",["Hola"]);');
      expect(await r2.text()).toBe('const __gt=__gtM("app",["Hola"]);');

      await rm(path.join(distDir, '_gt/headers/manifest.json'));
      const cached = await fetch(
        `${server.baseUrl}/_gt/es/es222222/assets/app.js`
      );
      expect(cached.status).toBe(200);
      expect(await cached.text()).toBe('const __gt=__gtM("app",["Hola"]);');
    } finally {
      await server.close();
    }
  });
});

describe('Cloudflare Workers adapter', () => {
  it('wires env.ASSETS, caches.default, and ctx.waitUntil, falling through to ASSETS', async () => {
    const files: Record<string, string> = {
      '/_gt/headers/manifest.json': JSON.stringify(sampleManifest),
      '/assets/app.js': 'const __gt=__gtM("app",["Hello"]);',
      '/_gt/headers/es/app.json': '["Hola"]',
      '/logo.svg': '<svg/>',
    };
    const assetsFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url
      );
      const body = files[url.pathname];
      return body !== undefined
        ? new Response(body, { status: 200 })
        : new Response('Not Found', { status: 404 });
    });

    const cacheMap = new Map<string, Response>();
    const prevCaches = (globalThis as { caches?: unknown }).caches;
    (globalThis as { caches?: unknown }).caches = {
      default: {
        match: async (req: Request) => cacheMap.get(req.url)?.clone(),
        put: async (req: Request, res: Response) => {
          cacheMap.set(req.url, res.clone());
        },
      },
    };

    try {
      const worker = createCloudflareHandler();
      const pending: Promise<unknown>[] = [];
      const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p) };

      const spliced = await worker.fetch(
        new Request('https://worker.example/_gt/es/es222222/assets/app.js'),
        { ASSETS: { fetch: assetsFetch } },
        ctx
      );
      expect(spliced.status).toBe(200);
      expect(await spliced.text()).toBe('const __gt=__gtM("app",["Hola"]);');
      await Promise.all(pending);
      expect(cacheMap.size).toBe(1);

      const blocked = await worker.fetch(
        new Request('https://worker.example/_gt/headers/manifest.json'),
        { ASSETS: { fetch: assetsFetch } },
        ctx
      );
      expect(blocked.status).toBe(404);

      const spoofed = await worker.fetch(
        new Request('https://worker.example/_gt/headers/manifest.json', {
          headers: { 'x-gt-edge-internal': '1' },
        }),
        { ASSETS: { fetch: assetsFetch } },
        ctx
      );
      expect(spoofed.status).toBe(404);

      const passthrough = await worker.fetch(
        new Request('https://worker.example/logo.svg'),
        { ASSETS: { fetch: assetsFetch } },
        ctx
      );
      expect(passthrough.status).toBe(200);
      expect(await passthrough.text()).toBe('<svg/>');
    } finally {
      if (prevCaches === undefined) {
        delete (globalThis as { caches?: unknown }).caches;
      } else {
        (globalThis as { caches?: unknown }).caches = prevCaches;
      }
    }
  });

  it('retries failed Cloudflare manifest loads and shares one in-flight load across concurrent requests', async () => {
    const files: Record<string, string> = {
      '/_gt/headers/manifest.json': JSON.stringify(sampleManifest),
      '/assets/app.js': 'const __gt=__gtM("app",["Hello"]);',
      '/_gt/headers/es/app.json': '["Hola"]',
    };
    let manifestReads = 0;
    let releaseManifest: (() => void) | undefined;
    const assetsFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url
      );
      if (url.pathname === '/_gt/headers/manifest.json') {
        manifestReads++;
        if (manifestReads === 1) {
          return new Response('unavailable', { status: 503 });
        }
        await new Promise<void>((resolve) => {
          releaseManifest = resolve;
        });
      }
      const body = files[url.pathname];
      return body !== undefined
        ? new Response(body, { status: 200 })
        : new Response('Not Found', { status: 404 });
    });

    const worker = createCloudflareHandler({ cache: false });
    await expect(
      worker.fetch(
        new Request('https://worker.example/_gt/es/es222222/assets/app.js'),
        { ASSETS: { fetch: assetsFetch } }
      )
    ).rejects.toThrow('HTTP 503');

    const p1 = worker.fetch(
      new Request('https://worker.example/_gt/es/es222222/assets/app.js'),
      { ASSETS: { fetch: assetsFetch } }
    );
    const p2 = worker.fetch(
      new Request('https://worker.example/_gt/es/es222222/assets/app.js'),
      { ASSETS: { fetch: assetsFetch } }
    );
    await new Promise((r) => setTimeout(r, 10));
    expect(manifestReads).toBe(2);
    releaseManifest!();

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(await r1.text()).toBe('const __gt=__gtM("app",["Hola"]);');
    expect(await r2.text()).toBe('const __gt=__gtM("app",["Hola"]);');
    expect(manifestReads).toBe(2);
  });
});
