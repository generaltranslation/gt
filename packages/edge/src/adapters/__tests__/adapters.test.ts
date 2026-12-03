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
        headers: { accept: 'text/html', cookie: 'gt_locale=es' },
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
});
