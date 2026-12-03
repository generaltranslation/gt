import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  brotliCompressSync,
  deflateSync,
  gzipSync,
  inflateSync,
} from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryLruCache } from '../../caches/caches';
import { MemoryAssetStore } from '../../stores/memoryStore';
import { createAstroMiddleware } from '../astro';
import { createAstroNodeMiddleware, gtEdgeAstro } from '../astroIntegration';
import { localizeStaticPages } from '../staticPages';
import { createTanStackStartProxy } from '../tanstackStart';
import {
  APP,
  APP_SOURCE,
  FR_APP_HEADER,
  FR_HASH,
  LAZY,
  LAZY_SOURCE,
  SSR_DOCUMENT,
  VENDOR,
  VENDOR_SOURCE,
  buildFiles,
  clientFiles,
  headerFiles,
  htmlResponse,
  localized,
  manifest,
  writeTree,
} from './spliceFixture';

const ORIGIN = 'https://app.example';
const LOCALIZED_DOCUMENT = SSR_DOCUMENT.replaceAll(
  `"${APP}"`,
  `"${localized(APP)}"`
)
  .replaceAll(`"${LAZY}"`, `"${localized(LAZY)}"`)
  .replaceAll(`"${VENDOR}"`, `"${localized(VENDOR)}"`);

function createStore(): MemoryAssetStore {
  return new MemoryAssetStore({
    chunks: { [APP]: APP_SOURCE, [LAZY]: LAZY_SOURCE, [VENDOR]: VENDOR_SOURCE },
    headers: Object.fromEntries(
      Object.entries(headerFiles()).map(([file, contents]) => [
        `/_gt-headers/${file}`,
        contents,
      ])
    ),
  });
}

function request(pathname: string, init?: RequestInit): Request {
  return new Request(`${ORIGIN}${pathname}`, init);
}

let workDir: string;

beforeEach(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), 'gt-edge-ssr-'));
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

describe('createTanStackStartProxy', () => {
  function setUp(options: { cache?: MemoryLruCache } = {}) {
    const render = vi.fn(async (incoming: Request, ..._args: unknown[]) =>
      new URL(incoming.url).pathname.endsWith('.json')
        ? Response.json({ ok: true })
        : htmlResponse(SSR_DOCUMENT)
    );
    const proxy = createTanStackStartProxy({
      store: createStore(),
      cache: options.cache,
    });
    return { render, fetch: proxy.wrapFetch(render), proxy };
  }

  it('serves a localized chunk without rendering, immutable and with no Vary', async () => {
    const { render, fetch } = setUp();
    const response = await fetch(request(localized(APP)));

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(
      APP_SOURCE.replace('["Hello"]', FR_APP_HEADER.trim())
    );
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=31536000, immutable'
    );
    expect(response.headers.get('vary')).toBeNull();
    expect(render).not.toHaveBeenCalled();
  });

  it("resolves a localized chunk's relative imports with no redirect", async () => {
    const { fetch } = setUp();
    const chunkUrl = `${ORIGIN}${localized(APP)}`;
    const lazy = await fetch(
      new Request(new URL('./lazy-def456.js', chunkUrl))
    );
    const vendor = await fetch(
      new Request(new URL('./vendor-789xyz.js', chunkUrl))
    );

    expect([lazy.status, vendor.status]).toEqual([200, 200]);
    expect(await lazy.text()).toBe(
      LAZY_SOURCE.replace('["Lazy page"]', '["Page différée"]')
    );
    expect(await vendor.text()).toBe(VENDOR_SOURCE);
    expect(vendor.headers.get('cache-control')).toBe(
      'public, max-age=31536000, immutable'
    );
    expect(vendor.headers.get('etag')).toBe(`"gt-fr-${FR_HASH}"`);
    const revalidated = await fetch(
      request(localized(VENDOR), {
        headers: { 'if-none-match': `"gt-fr-${FR_HASH}"` },
      })
    );
    expect(revalidated.status).toBe(304);
  });

  it.each([
    '/_gt-headers/manifest.json',
    '/_gt-headers/fr/apphead01.json',
    '/%5Fgt-headers/manifest.json',
    '/_GT-HEADERS/manifest.json',
  ])('never serves %s', async (pathname) => {
    const { render, fetch } = setUp();
    const response = await fetch(request(pathname));

    expect(response.status).toBe(404);
    expect(render).not.toHaveBeenCalled();
  });

  it('points a document rendered under a locale prefix at its locale, with no Vary', async () => {
    const { fetch } = setUp();
    const response = await fetch(request('/fr/about'));

    expect(await response.text()).toBe(LOCALIZED_DOCUMENT);
    expect(response.headers.get('vary')).toBeNull();
    expect(response.headers.get('content-length')).toBeNull();
  });

  it.each([
    ['the default locale', '/about', {}],
    ['a compressed document', '/fr/about', { 'content-encoding': 'zstd' }],
  ])('leaves %s unchanged', async (_name, pathname, headers) => {
    const proxy = createTanStackStartProxy({ store: createStore() });
    const original = htmlResponse(SSR_DOCUMENT, headers);
    const response = await proxy.wrapFetch(async () => original)(
      request(pathname)
    );

    expect(response).toBe(original);
  });

  it('passes a non-document request to TanStack Start unchanged', async () => {
    const { render, fetch } = setUp();
    const response = await fetch(request('/fr/api/data.json'));

    expect(await response.json()).toEqual({ ok: true });
    expect(render).toHaveBeenCalledTimes(1);
  });

  it("caches through the platform's waitUntil", async () => {
    const { fetch } = setUp({ cache: new MemoryLruCache() });
    const waitUntil = vi.fn();
    await fetch(request(localized(APP)), {}, { waitUntil });

    expect(waitUntil).toHaveBeenCalledTimes(1);
  });
});

describe('createAstroMiddleware', () => {
  async function writeSsrBuild() {
    await writeTree(path.join(workDir, 'dist/client'), clientFiles());
    await writeTree(path.join(workDir, 'dist/server/gt'), headerFiles());
    return createAstroNodeMiddleware({
      root: path.join(workDir, 'dist/client'),
      headersRoot: path.join(workDir, 'dist/server/gt'),
    });
  }

  it('serves localized chunks with headers kept outside the client directory', async () => {
    const middleware = await writeSsrBuild();
    const next = vi.fn(async () => new Response('page'));
    const response = await middleware(
      { request: request(localized(APP)) },
      next
    );

    expect(await response.text()).toBe(
      APP_SOURCE.replace('["Hello"]', FR_APP_HEADER.trim())
    );
    expect(response.headers.get('vary')).toBeNull();
    expect(next).not.toHaveBeenCalled();
  });

  it('never serves the headers directory', async () => {
    const middleware = await writeSsrBuild();
    const next = vi.fn(async () => new Response('page'));
    const response = await middleware(
      { request: request('/_gt-headers/manifest.json') },
      next
    );

    expect(response.status).toBe(404);
    expect(next).not.toHaveBeenCalled();
  });

  it('renders pages, pointing one under a locale prefix at its locale', async () => {
    const middleware = await writeSsrBuild();
    const next = async () => htmlResponse(SSR_DOCUMENT);

    expect(
      await (await middleware({ request: request('/fr/') }, next)).text()
    ).toBe(LOCALIZED_DOCUMENT);
    expect(
      await (await middleware({ request: request('/') }, next)).text()
    ).toBe(SSR_DOCUMENT);
  });

  it('reads the headers from the client directory with headersRoot: false', async () => {
    await writeTree(path.join(workDir, 'dist'), buildFiles());
    const middleware = createAstroNodeMiddleware({
      root: path.join(workDir, 'dist'),
      headersRoot: false,
    });
    const response = await middleware(
      { request: request(localized(LAZY)) },
      async () => new Response('page')
    );

    expect(await response.text()).toBe(
      LAZY_SOURCE.replace('["Lazy page"]', '["Page différée"]')
    );
  });
});

describe('gtEdgeAstro', () => {
  const root = () => pathToFileURL(`${workDir}/`);

  it('writes each locale and deletes the headers directory in static mode', async () => {
    const dist = path.join(workDir, 'dist');
    await writeTree(dist, buildFiles());
    const integration = gtEdgeAstro();
    const info = vi.fn();
    integration.hooks['astro:config:done']({ config: { root: root() } });
    await integration.hooks['astro:build:done']({
      dir: pathToFileURL(`${dist}/`),
      logger: { info },
    });

    expect(
      readFileSync(path.join(dist, localized(LAZY).slice(1)), 'utf8')
    ).toBe(LAZY_SOURCE.replace('["Lazy page"]', '["Page différée"]'));
    expect(
      readFileSync(path.join(dist, localized(VENDOR).slice(1)), 'utf8')
    ).toBe(VENDOR_SOURCE);
    expect(existsSync(path.join(dist, '_gt-headers'))).toBe(false);
    expect(readFileSync(path.join(dist, '_headers'), 'utf8')).toContain(
      '/_gt/*'
    );
    expect(info).toHaveBeenCalledTimes(1);
  });

  it('moves the headers out of the client directory in SSR mode, for the middleware to read', async () => {
    const client = path.join(workDir, 'dist/client');
    await writeTree(client, buildFiles());
    const integration = gtEdgeAstro({ mode: 'ssr' });
    integration.hooks['astro:config:done']({
      config: {
        root: root(),
        build: { server: pathToFileURL(`${workDir}/dist/server/`) },
      },
    });
    await integration.hooks['astro:build:done']({
      dir: pathToFileURL(`${client}/`),
    });

    expect(existsSync(path.join(client, '_gt-headers'))).toBe(false);
    expect(existsSync(path.join(workDir, 'dist/server/gt/manifest.json'))).toBe(
      true
    );
    const middleware = createAstroNodeMiddleware({
      root: client,
      headersRoot: path.join(workDir, 'dist/server/gt'),
    });
    const response = await middleware(
      { request: request(localized(APP)) },
      async () => new Response('page')
    );
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=31536000, immutable'
    );
  });

  it('refuses a headersRoot inside the client directory', async () => {
    const client = path.join(workDir, 'dist/client');
    await writeTree(client, buildFiles());
    const integration = gtEdgeAstro({
      mode: 'ssr',
      headersRoot: 'dist/client/gt',
    });
    integration.hooks['astro:config:done']({ config: { root: root() } });

    await expect(
      integration.hooks['astro:build:done']({
        dir: pathToFileURL(`${client}/`),
      })
    ).rejects.toThrow('inside the client build directory');
    expect(existsSync(path.join(client, 'gt'))).toBe(false);
    expect(existsSync(path.join(client, '_gt-headers/manifest.json'))).toBe(
      true
    );
  });

  it('leaves a build without a manifest alone', async () => {
    const dist = path.join(workDir, 'dist');
    await writeTree(dist, clientFiles());
    await gtEdgeAstro().hooks['astro:build:done']({
      dir: pathToFileURL(`${dist}/`),
    });

    expect(existsSync(path.join(dist, '_headers'))).toBe(false);
  });
});

describe('createTanStackStartProxy with a base and split stores', () => {
  it.each([
    ['/app/fr/about', LOCALIZED_DOCUMENT],
    ['/app/about', SSR_DOCUMENT],
  ])('reads the locale of %s under the base /app/', async (pathname, html) => {
    const proxy = createTanStackStartProxy({
      store: createStore(),
      base: '/app/',
    });
    const response = await proxy.wrapFetch(async () =>
      htmlResponse(SSR_DOCUMENT)
    )(request(pathname));

    expect(await response.text()).toBe(html);
  });

  it('reads chunks from store and the headers from headersStore', async () => {
    const proxy = createTanStackStartProxy({
      store: new MemoryAssetStore({
        chunks: {
          [APP]: APP_SOURCE,
          [LAZY]: LAZY_SOURCE,
          [VENDOR]: VENDOR_SOURCE,
        },
      }),
      headersStore: new MemoryAssetStore({
        headers: Object.fromEntries(
          Object.entries(headerFiles()).map(([file, contents]) => [
            `/${file}`,
            contents,
          ])
        ),
      }),
    });
    const fetch = proxy.wrapFetch(async () => htmlResponse(SSR_DOCUMENT));

    expect(await (await fetch(request(localized(APP)))).text()).toBe(
      APP_SOURCE.replace('["Hello"]', FR_APP_HEADER.trim())
    );
    expect((await fetch(request('/_gt-headers/manifest.json'))).status).toBe(
      404
    );
    expect(await (await fetch(request('/fr/about'))).text()).toBe(
      LOCALIZED_DOCUMENT
    );
  });
});

describe('createAstroMiddleware with a custom headersPrefix', () => {
  it('reads the manifest under headersPrefix and never serves it', async () => {
    const privateManifest = {
      ...manifest,
      headersPrefix: '/private-gt',
      chunks: Object.fromEntries(
        Object.entries(manifest.chunks).map(([file, chunk]) => [
          file,
          {
            locales: {
              fr: {
                ...chunk.locales.fr,
                headerFile: chunk.locales.fr.headerFile.replace(
                  '/_gt-headers',
                  '/private-gt'
                ),
              },
            },
          },
        ])
      ),
    };
    const middleware = createAstroMiddleware({
      headersPrefix: '/private-gt',
      store: new MemoryAssetStore({
        chunks: { [APP]: APP_SOURCE },
        headers: {
          '/private-gt/manifest.json': JSON.stringify(privateManifest),
          '/private-gt/fr/apphead01.json': FR_APP_HEADER,
        },
      }),
    });
    const next = vi.fn(async () => new Response('page'));

    expect(
      await (
        await middleware({ request: request(localized(APP)) }, next)
      ).text()
    ).toBe(APP_SOURCE.replace('["Hello"]', FR_APP_HEADER.trim()));
    expect(
      (
        await middleware(
          { request: request('/private-gt/manifest.json') },
          next
        )
      ).status
    ).toBe(404);
    expect(next).not.toHaveBeenCalled();
  });
});

describe('gtEdgeAstro guards and prerendered pages', () => {
  const root = () => pathToFileURL(`${workDir}/`);
  const client = () => path.join(workDir, 'dist/client');

  async function buildSsr(
    headersRoot: string,
    server: string | undefined = undefined
  ) {
    const integration = gtEdgeAstro({ mode: 'ssr', headersRoot });
    integration.hooks['astro:config:done']({
      config: {
        root: root(),
        build: server
          ? { server: pathToFileURL(`${path.join(workDir, server)}/`) }
          : undefined,
      },
    });
    await integration.hooks['astro:build:done']({
      dir: pathToFileURL(`${client()}/`),
    });
  }

  it.each([
    ['the client build', 'dist/client', undefined, 'inside the client build'],
    ['an ancestor of the client build', 'dist', undefined, 'holds the client'],
    ['the project root', '.', undefined, 'holds the client'],
    ['the server build', 'dist/server', 'dist/server', 'holds the server'],
    [
      'a directory with files gt-edge did not write',
      'dist/server',
      undefined,
      'did not write',
    ],
  ])(
    'refuses %s before changing anything',
    async (_name, headersRoot, server, message) => {
      await writeTree(client(), buildFiles());
      await writeTree(path.join(workDir, 'dist/server'), {
        'entry.mjs': 'export {};',
      });

      await expect(buildSsr(headersRoot, server)).rejects.toThrow(message);
      expect(readFileSync(path.join(client(), APP.slice(1)), 'utf8')).toBe(
        APP_SOURCE
      );
      expect(existsSync(path.join(client(), '_gt-headers/manifest.json'))).toBe(
        true
      );
      expect(existsSync(path.join(workDir, 'dist/server/entry.mjs'))).toBe(
        true
      );
    }
  );

  it('replaces the headers an earlier build moved', async () => {
    await writeTree(client(), buildFiles());
    await buildSsr('dist/server/gt', 'dist/server');
    await writeTree(client(), buildFiles());
    await buildSsr('dist/server/gt', 'dist/server');

    expect(
      readFileSync(path.join(workDir, 'dist/server/gt/manifest.json'), 'utf8')
    ).toBe(JSON.stringify(manifest));
  });

  it('refuses a headersRoot holding a file its manifest does not name', async () => {
    await writeTree(client(), buildFiles());
    const headersRoot = path.join(workDir, 'dist/server/gt');
    await writeTree(headersRoot, {
      'manifest.json': JSON.stringify(manifest),
      'fr/custom.txt': 'mine',
    });

    await expect(buildSsr('dist/server/gt', 'dist/server')).rejects.toThrow(
      'did not write'
    );
    expect(readFileSync(path.join(headersRoot, 'fr/custom.txt'), 'utf8')).toBe(
      'mine'
    );
    expect(existsSync(path.join(client(), '_gt-headers/manifest.json'))).toBe(
      true
    );
  });

  it.each([
    ['directory', 'fr/index.html', 'fr/about/index.html'],
    ['file', 'fr.html', 'fr/about.html'],
  ])(
    "points each locale's prerendered pages at its chunks in static mode, with build.format %s",
    async (_format, home, about) => {
      const dist = path.join(workDir, 'dist');
      const shell = '<!doctype html><html><body>shell</body></html>';
      await writeTree(dist, {
        ...buildFiles(),
        '_gt-headers/manifest.json': JSON.stringify({
          ...manifest,
          documents: { en: '/index.html', fr: '/_gt-headers/fr/index.html' },
        }),
        'index.html': shell,
        '_gt-headers/fr/index.html': shell,
        'about/index.html': SSR_DOCUMENT,
        [home]: SSR_DOCUMENT,
        [about]: SSR_DOCUMENT,
      });
      const integration = gtEdgeAstro();
      integration.hooks['astro:config:done']({ config: { root: root() } });
      await integration.hooks['astro:build:done']({
        dir: pathToFileURL(`${dist}/`),
      });

      const page = (file: string) =>
        readFileSync(path.join(dist, file), 'utf8');
      expect(page(home)).toBe(LOCALIZED_DOCUMENT);
      expect(page(about)).toBe(LOCALIZED_DOCUMENT);
      expect(page('about/index.html')).toBe(SSR_DOCUMENT);
      expect(page(about)).toContain(`/_gt/fr/${FR_HASH}/`);
      expect(existsSync(path.join(dist, 'fr/index.html'))).toBe(
        home === 'fr/index.html'
      );
    }
  );
});

describe('liveSwitch SSR proxy and static pages', () => {
  const APP_ID = 'appLayout01';
  const LAZY_ID = 'lazyLayout2';
  const LIVE_APP_SOURCE = `const __gt=__gtM("${APP_ID}","en",["Hello"]);\nimport "./vendor-789xyz.js";\nexport const lazy = () => import("./lazy-def456.js");\n`;
  const LIVE_LAZY_SOURCE = `const __gt=__gtM("${LAZY_ID}","en",["Lazy page"]);\nexport const label = __gt[0];\n`;
  const liveManifest = {
    ...manifest,
    liveSwitch: {},
    chunks: {
      [APP]: {
        id: APP_ID,
        slots: 1,
        locales: {
          en: {
            hash: 'enlocale01',
            headerFile: '/_gt-headers/en/apphead01.json',
          },
          fr: { hash: FR_HASH, headerFile: '/_gt-headers/fr/apphead01.json' },
        },
      },
      [LAZY]: {
        id: LAZY_ID,
        slots: 1,
        locales: {
          en: {
            hash: 'enlocale01',
            headerFile: '/_gt-headers/en/lazyhead1.json',
          },
          fr: { hash: FR_HASH, headerFile: '/_gt-headers/fr/lazyhead1.json' },
        },
      },
    },
  };

  function liveBuildFiles(): Record<string, string> {
    return {
      'assets/app-abc123.js': LIVE_APP_SOURCE,
      'assets/lazy-def456.js': LIVE_LAZY_SOURCE,
      'assets/vendor-789xyz.js': VENDOR_SOURCE,
      'assets/app-abc123.css': 'body{}',
      '_gt-headers/en/apphead01.json': '["Hello"]\n',
      '_gt-headers/en/lazyhead1.json': '["Lazy page"]\n',
      '_gt-headers/fr/apphead01.json': FR_APP_HEADER,
      '_gt-headers/fr/lazyhead1.json': '["Page différée"]\n',
      '_gt-headers/manifest.json': JSON.stringify(liveManifest),
    };
  }

  it('serves /_gt/switch, /_gt/slots/:locale/:id.json, and injects live-switch runtime into default and localized TanStack Start SSR responses', async () => {
    const store = new MemoryAssetStore({
      chunks: {
        [APP]: LIVE_APP_SOURCE,
        [LAZY]: LIVE_LAZY_SOURCE,
        [VENDOR]: VENDOR_SOURCE,
      },
      headers: {
        '/_gt-headers/en/apphead01.json': '["Hello"]\n',
        '/_gt-headers/en/lazyhead1.json': '["Lazy page"]\n',
        '/_gt-headers/fr/apphead01.json': FR_APP_HEADER,
        '/_gt-headers/fr/lazyhead1.json': '["Page différée"]\n',
        '/_gt-headers/manifest.json': JSON.stringify(liveManifest),
      },
    });
    const proxy = createTanStackStartProxy({ store, cspNonce: 'ssr-nonce' });
    const fetch = proxy.wrapFetch(async () => htmlResponse(SSR_DOCUMENT));

    const chunkRes = await fetch(request(localized(APP)));
    expect(chunkRes.status).toBe(200);
    expect(await chunkRes.text()).toContain(
      `const __gt=__gtM("${APP_ID}","fr",["Bonjour"]);`
    );

    const switchRes = await fetch(
      request(`/_gt/switch?locale=fr&chunks=${APP_ID},${LAZY_ID}`)
    );
    expect(switchRes.status).toBe(200);
    expect(await switchRes.json()).toEqual({
      locale: 'fr',
      slots: {
        [APP_ID]: ['Bonjour'],
        [LAZY_ID]: ['Page différée'],
      },
    });

    const slotRes = await fetch(request(`/_gt/slots/fr/${APP_ID}.json`));
    expect(slotRes.status).toBe(200);
    expect(await slotRes.json()).toEqual(['Bonjour']);

    const defaultDoc = await (await fetch(request('/about'))).text();
    expect(defaultDoc).toContain('<head><script nonce="ssr-nonce">');
    expect(defaultDoc).toContain('"/_gt/switch"');
    expect(defaultDoc).toContain(`src="${APP}"`);

    const frDoc = await (await fetch(request('/fr/about'))).text();
    expect(frDoc).toContain('<head><script nonce="ssr-nonce">');
    expect(frDoc).toContain('"/_gt/switch"');
    expect(frDoc).toContain(`src="${localized(APP)}"`);
  });

  it('injects live-switch runtime into gzip-compressed GET and identity POST responses while keeping HEAD bodyless', async () => {
    const store = new MemoryAssetStore({
      chunks: {
        [APP]: LIVE_APP_SOURCE,
        [LAZY]: LIVE_LAZY_SOURCE,
        [VENDOR]: VENDOR_SOURCE,
      },
      headers: {
        '/_gt-headers/en/apphead01.json': '["Hello"]\n',
        '/_gt-headers/en/lazyhead1.json': '["Lazy page"]\n',
        '/_gt-headers/fr/apphead01.json': FR_APP_HEADER,
        '/_gt-headers/fr/lazyhead1.json': '["Page différée"]\n',
        '/_gt-headers/manifest.json': JSON.stringify(liveManifest),
      },
    });
    const proxy = createTanStackStartProxy({ store });

    const gzipBytes = new Uint8Array(
      await new Response(
        new Blob([SSR_DOCUMENT])
          .stream()
          .pipeThrough(new CompressionStream('gzip'))
      ).arrayBuffer()
    );
    const gzipFetch = proxy.wrapFetch(
      async () =>
        new Response(gzipBytes, {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'content-encoding': 'gzip',
            'content-length': String(gzipBytes.byteLength),
            etag: '"gz-etag"',
          },
        })
    );
    const gzipRes = await gzipFetch(request('/fr/about'));
    expect(gzipRes.headers.get('content-encoding')).toBeNull();
    expect(gzipRes.headers.get('content-length')).toBeNull();
    expect(gzipRes.headers.get('etag')).toBeNull();
    const decompressed = await gzipRes.text();
    expect(decompressed).toContain('<head><script>');
    expect(decompressed).toContain('__gtM');
    expect(decompressed).toContain(`src="${localized(APP)}"`);

    const postFetch = proxy.wrapFetch(async () => htmlResponse(SSR_DOCUMENT));
    const postRes = await postFetch(
      request('/fr/contact', { method: 'POST', body: 'message=hi' })
    );
    const postHtml = await postRes.text();
    expect(postHtml).toContain('<head><script>');
    expect(postHtml).toContain('__gtM');
    expect(postHtml).toContain(`src="${localized(APP)}"`);

    const headFetch = proxy.wrapFetch(
      async () =>
        new Response(null, {
          headers: { 'content-type': 'text/html; charset=utf-8' },
        })
    );
    const headRes = await headFetch(request('/fr/about', { method: 'HEAD' }));
    expect(headRes.body).toBeNull();
  });

  it('injects live-switch runtime with staticSlots into default and localized static pages', async () => {
    const dist = path.join(workDir, 'dist');
    await writeTree(dist, {
      ...liveBuildFiles(),
      'index.html': SSR_DOCUMENT,
      'about/index.html': SSR_DOCUMENT,
      'fr/index.html': SSR_DOCUMENT,
      'fr/about/index.html': SSR_DOCUMENT,
      '_gt-headers/fr/index.html': SSR_DOCUMENT,
    });

    const result = await localizeStaticPages({
      distDir: dist,
      manifestPath: '/_gt-headers/manifest.json',
    });

    expect(result.skippedLocales).toEqual([]);
    expect(result.pages.sort()).toEqual([
      'about/index.html',
      'fr/about/index.html',
      'fr/index.html',
      'index.html',
    ]);

    const readPage = (file: string) =>
      readFileSync(path.join(dist, file), 'utf8');
    const enHtml = readPage('about/index.html');
    const frHtml = readPage('fr/about/index.html');

    expect(enHtml).toContain('<head><script>');
    expect(enHtml).toContain(`src="${APP}"`);
    expect(enHtml).toContain('"/_gt/slots"');
    expect(enHtml).not.toContain('"/_gt/switch"');

    expect(frHtml).toContain('<head><script>');
    expect(frHtml).toContain(`src="${localized(APP)}"`);
    expect(frHtml).toContain('"/_gt/slots"');
    expect(frHtml).not.toContain('"/_gt/switch"');

    expect(readPage('_gt-headers/fr/index.html')).toBe(SSR_DOCUMENT);
  });

  it('delivers a nonce-free SSR shell through createTanStackStartProxy before a deferred chunk arrives', async () => {
    const store = new MemoryAssetStore({
      chunks: {
        [APP]: LIVE_APP_SOURCE,
        [LAZY]: LIVE_LAZY_SOURCE,
        [VENDOR]: VENDOR_SOURCE,
      },
      headers: {
        '/_gt-headers/en/apphead01.json': '["Hello"]\n',
        '/_gt-headers/en/lazyhead1.json': '["Lazy page"]\n',
        '/_gt-headers/fr/apphead01.json': FR_APP_HEADER,
        '/_gt-headers/fr/lazyhead1.json': '["Page différée"]\n',
        '/_gt-headers/manifest.json': JSON.stringify(liveManifest),
      },
    });
    const proxy = createTanStackStartProxy({ store });
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    let releaseSecondChunk!: () => void;
    const secondChunkGate = new Promise<void>((resolve) => {
      releaseSecondChunk = resolve;
    });
    const shell = `<!doctype html><html><head><script type="module" src="${APP}"></script></head><body><div id="shell">Loading</div>`;
    const deferred = '<div id="deferred">Loaded</div></body></html>';

    const handler = proxy.wrapFetch(
      async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            async start(controller) {
              controller.enqueue(encoder.encode(shell));
              await secondChunkGate;
              controller.enqueue(encoder.encode(deferred));
              controller.close();
            },
          }),
          { headers: { 'content-type': 'text/html; charset=utf-8' } }
        )
    );

    const res = await handler(request('/fr/about'));
    const reader = res.body!.getReader();
    const first = await Promise.race([
      reader.read(),
      new Promise<'timeout'>((resolve) =>
        setTimeout(() => resolve('timeout'), 200)
      ),
    ]);
    expect(first).not.toBe('timeout');
    const firstChunkText = decoder.decode(
      (first as ReadableStreamReadResult<Uint8Array>).value,
      { stream: true }
    );
    expect(firstChunkText).toContain('<head><script>');
    expect(firstChunkText).toContain(`src="${localized(APP)}"`);
    expect(firstChunkText).toContain('Loading');
    expect(firstChunkText).not.toContain('Loaded');

    releaseSecondChunk();
    let tail = '';
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      tail += decoder.decode(next.value, { stream: true });
    }
    tail += decoder.decode();
    expect(tail).toBe(deferred);
  });

  it('localizes a fetched gzip origin response and a raw Brotli response through createTanStackStartProxy', async () => {
    const store = new MemoryAssetStore({
      chunks: {
        [APP]: LIVE_APP_SOURCE,
        [LAZY]: LIVE_LAZY_SOURCE,
        [VENDOR]: VENDOR_SOURCE,
      },
      headers: {
        '/_gt-headers/en/apphead01.json': '["Hello"]\n',
        '/_gt-headers/en/lazyhead1.json': '["Lazy page"]\n',
        '/_gt-headers/fr/apphead01.json': FR_APP_HEADER,
        '/_gt-headers/fr/lazyhead1.json': '["Page différée"]\n',
        '/_gt-headers/manifest.json': JSON.stringify(liveManifest),
      },
    });
    const proxy = createTanStackStartProxy({ store });

    // Real HTTP server sending gzip, deflate, and Brotli HTML (including text-first
    // documents and HEAD responses) so fetch() returns decoded bodies with Content-Encoding set.
    const gzippedPayload = gzipSync(Buffer.from(SSR_DOCUMENT, 'utf8'));
    const brHtmlPayload = brotliCompressSync(Buffer.from(SSR_DOCUMENT, 'utf8'));
    const brErrorPayload = brotliCompressSync(
      Buffer.from('Page unavailable', 'utf8')
    );
    const brSemicolonPayload = brotliCompressSync(Buffer.from(';', 'utf8'));
    const deflatePeoplePayload = deflateSync(Buffer.from('80 people', 'utf8'));
    const server = createServer((req, res) => {
      const send = (
        status: number,
        encoding: string,
        payload: Buffer,
        etag: string
      ) => {
        res.writeHead(status, {
          'content-type': 'text/html; charset=utf-8',
          'content-encoding': encoding,
          'content-length': String(payload.byteLength),
          etag,
        });
        if (req.method === 'HEAD') {
          res.end();
        } else {
          res.end(payload);
        }
      };
      if (req.url === '/fr/br-html' || req.url === '/en-pass') {
        send(200, 'br', brHtmlPayload, '"br-html"');
        return;
      }
      if (req.url === '/fr/br-error') {
        send(503, 'br', brErrorPayload, '"br-err"');
        return;
      }
      if (req.url === '/fr/br-semi') {
        send(200, 'br', brSemicolonPayload, '"br-semi"');
        return;
      }
      if (req.url === '/fr/deflate-people') {
        send(200, 'deflate', deflatePeoplePayload, '"def-ppl"');
        return;
      }
      send(200, 'gzip', gzippedPayload, '"gz-html"');
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve)
    );
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('Expected TCP server address');
    }
    try {
      const originBase = `http://127.0.0.1:${address.port}`;
      const fetchedProxy = proxy.wrapFetch(async (req) =>
        fetch(`${originBase}${new URL(req.url).pathname}`, {
          method: req.method,
        })
      );

      // Fetched gzipped HTML
      const fetchedRes = await fetchedProxy(request('/fr/about'));
      expect(fetchedRes.headers.get('content-encoding')).toBeNull();
      expect(fetchedRes.headers.get('content-length')).toBeNull();
      const fetchedHtml = await fetchedRes.text();
      expect(fetchedHtml).toContain('<head><script>');
      expect(fetchedHtml).toContain('__gtM');
      expect(fetchedHtml).toContain(`src="${localized(APP)}"`);

      // Direct fetched Brotli HTML, text-first error, 0x3b ';', and deflate '80 people'
      // (all work on both Node 20 and Node 24)
      const fetchedBrRes = await fetchedProxy(request('/fr/br-html'));
      expect(fetchedBrRes.headers.get('content-encoding')).toBeNull();
      expect(fetchedBrRes.headers.get('content-length')).toBeNull();
      expect(fetchedBrRes.headers.get('etag')).toBeNull();
      const fetchedBrHtml = await fetchedBrRes.text();
      expect(fetchedBrHtml).toContain('<head><script>');
      expect(fetchedBrHtml).toContain(`src="${localized(APP)}"`);

      // HEAD on the same localized Brotli URL matches GET's representation metadata
      const fetchedBrHead = await fetchedProxy(
        request('/fr/br-html', { method: 'HEAD' })
      );
      expect(fetchedBrHead.body).toBeNull();
      expect(fetchedBrHead.headers.get('content-encoding')).toBeNull();
      expect(fetchedBrHead.headers.get('content-length')).toBeNull();
      expect(fetchedBrHead.headers.get('etag')).toBeNull();

      const fetchedBrError = await fetchedProxy(request('/fr/br-error'));
      expect(fetchedBrError.status).toBe(503);
      expect(fetchedBrError.headers.get('content-encoding')).toBeNull();
      expect(fetchedBrError.headers.get('content-length')).toBeNull();
      expect(await fetchedBrError.text()).toBe('Page unavailable');

      const fetchedBrSemi = await fetchedProxy(request('/fr/br-semi'));
      expect(fetchedBrSemi.headers.get('content-encoding')).toBeNull();
      expect(await fetchedBrSemi.text()).toBe(';');

      const fetchedDeflatePeople = await fetchedProxy(
        request('/fr/deflate-people')
      );
      expect(fetchedDeflatePeople.headers.get('content-encoding')).toBeNull();
      expect(await fetchedDeflatePeople.text()).toBe('80 people');

      // Middleware copying a fetched Response (clearing response.url) with decodedBody: true
      // survives on both Node 20 and Node 24 with consistent headers.
      const decodedProxy = createTanStackStartProxy({
        store,
        decodedBody: true,
      });
      const copiedFetch = decodedProxy.wrapFetch(async (req) => {
        const upstream = await fetch(
          `${originBase}${new URL(req.url).pathname}`
        );
        const headers = new Headers(upstream.headers);
        headers.set('x-middleware', 'copied');
        return new Response(upstream.body, {
          status: upstream.status,
          statusText: upstream.statusText,
          headers,
        });
      });
      const copiedBr = await copiedFetch(request('/fr/br-html'));
      expect(copiedBr.headers.get('x-middleware')).toBe('copied');
      expect(copiedBr.headers.get('content-encoding')).toBeNull();
      expect(copiedBr.headers.get('content-length')).toBeNull();
      const copiedBrHtml = await copiedBr.text();
      expect(copiedBrHtml).toContain('<head><script>');
      expect(copiedBrHtml).toContain(`src="${localized(APP)}"`);

      const copiedSemi = await copiedFetch(request('/fr/br-semi'));
      expect(copiedSemi.headers.get('content-encoding')).toBeNull();
      expect(copiedSemi.headers.get('content-length')).toBeNull();
      expect(await copiedSemi.text()).toBe(';');

      const copiedDeflate = await copiedFetch(request('/fr/deflate-people'));
      expect(copiedDeflate.headers.get('content-encoding')).toBeNull();
      expect(await copiedDeflate.text()).toBe('80 people');

      // Pass-through page (liveSwitch: null, default locale) preserves origin metadata on both GET and HEAD
      const noLiveStore = new MemoryAssetStore({
        chunks: {
          [APP]: APP_SOURCE,
          [LAZY]: LAZY_SOURCE,
          [VENDOR]: VENDOR_SOURCE,
        },
        headers: {
          '/_gt-headers/fr/apphead01.json': FR_APP_HEADER,
          '/_gt-headers/manifest.json': JSON.stringify(manifest),
        },
      });
      const passProxy = createTanStackStartProxy({ store: noLiveStore });
      const passRaw = passProxy.wrapFetch(
        async (req) =>
          new Response(
            req.method === 'HEAD' ? null : new Uint8Array(brHtmlPayload),
            {
              headers: {
                'content-type': 'text/html; charset=utf-8',
                'content-encoding': 'br',
                'content-length': String(brHtmlPayload.byteLength),
                etag: '"br-pass"',
              },
            }
          )
      );
      const passGet = await passRaw(request('/en-pass'));
      const passHead = await passRaw(request('/en-pass', { method: 'HEAD' }));
      expect(passGet.headers.get('content-encoding')).toBe('br');
      expect(passGet.headers.get('content-length')).toBe(
        String(brHtmlPayload.byteLength)
      );
      expect(passGet.headers.get('etag')).toBe('"br-pass"');
      expect(passHead.headers.get('content-encoding')).toBe('br');
      expect(passHead.headers.get('content-length')).toBe(
        String(brHtmlPayload.byteLength)
      );
      expect(passHead.headers.get('etag')).toBe('"br-pass"');

      // Pass-through default-locale route with decoded fetch() body AND middleware copy (decodedBody: true)
      // normalizes encoding/length/etag headers on both GET and HEAD.
      const passFetched = passProxy.wrapFetch(async (req) =>
        fetch(`${originBase}${new URL(req.url).pathname}`, {
          method: req.method,
        })
      );
      const passFetchedGet = await passFetched(request('/en-pass'));
      const passFetchedHead = await passFetched(
        request('/en-pass', { method: 'HEAD' })
      );
      expect(passFetchedGet.headers.get('content-encoding')).toBeNull();
      expect(passFetchedGet.headers.get('content-length')).toBeNull();
      expect(passFetchedGet.headers.get('etag')).toBeNull();
      expect(await passFetchedGet.text()).toBe(SSR_DOCUMENT);
      expect(passFetchedHead.headers.get('content-encoding')).toBeNull();
      expect(passFetchedHead.headers.get('content-length')).toBeNull();
      expect(passFetchedHead.headers.get('etag')).toBeNull();

      const passDecodedProxy = createTanStackStartProxy({
        store: noLiveStore,
        decodedBody: true,
      });
      const passCopied = passDecodedProxy.wrapFetch(async (req) => {
        const up = await fetch(`${originBase}${new URL(req.url).pathname}`, {
          method: req.method,
        });
        return new Response(up.body, {
          status: up.status,
          statusText: up.statusText,
          headers: new Headers(up.headers),
        });
      });
      const passCopiedGet = await passCopied(request('/en-pass'));
      const passCopiedHead = await passCopied(
        request('/en-pass', { method: 'HEAD' })
      );
      expect(passCopiedGet.headers.get('content-encoding')).toBeNull();
      expect(passCopiedGet.headers.get('content-length')).toBeNull();
      expect(passCopiedGet.headers.get('etag')).toBeNull();
      expect(await passCopiedGet.text()).toBe(SSR_DOCUMENT);
      expect(passCopiedHead.headers.get('content-encoding')).toBeNull();
      expect(passCopiedHead.headers.get('content-length')).toBeNull();
      expect(passCopiedHead.headers.get('etag')).toBeNull();

      // Encoded fetch response with non-empty response.url (e.g. workerd deflate / Bun decompress: false)
      // decompresses cleanly when decodedBody: false is specified.
      const rawFetchProxy = createTanStackStartProxy({
        store,
        decodedBody: false,
      });
      const deflateDoc = deflateSync(Buffer.from(SSR_DOCUMENT, 'utf8'));
      const rawFetchWrapped = rawFetchProxy.wrapFetch(async () => {
        const res = new Response(new Uint8Array(deflateDoc), {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'content-encoding': 'deflate',
            'content-length': String(deflateDoc.byteLength),
          },
        });
        Object.defineProperty(res, 'url', {
          value: `${originBase}/fr/about`,
        });
        return res;
      });
      const rawFetchRes = await rawFetchWrapped(request('/fr/about'));
      expect(rawFetchRes.headers.get('content-encoding')).toBeNull();
      expect(rawFetchRes.headers.get('content-length')).toBeNull();
      const rawFetchHtml = await rawFetchRes.text();
      expect(rawFetchHtml).toContain('<head><script>');
      expect(rawFetchHtml).toContain(`src="${localized(APP)}"`);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // Raw Brotli-compressed Response (capability-gated so Node 20 and Node 24 both assert exact behavior)
    let supportsBrotliStream = false;
    try {
      new DecompressionStream('brotli' as CompressionFormat);
      supportsBrotliStream = true;
    } catch {
      supportsBrotliStream = false;
    }
    const brotliPayload = brotliCompressSync(Buffer.from(SSR_DOCUMENT, 'utf8'));
    const brotliProxy = proxy.wrapFetch(
      async () =>
        new Response(new Uint8Array(brotliPayload), {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'content-encoding': 'br',
            'content-length': String(brotliPayload.byteLength),
            etag: '"br-etag"',
          },
        })
    );
    const brotliRes = await brotliProxy(request('/fr/about'));
    if (supportsBrotliStream) {
      expect(brotliRes.headers.get('content-encoding')).toBeNull();
      expect(brotliRes.headers.get('content-length')).toBeNull();
      expect(brotliRes.headers.get('etag')).toBeNull();
      const brotliHtml = await brotliRes.text();
      expect(brotliHtml).toContain('<head><script>');
      expect(brotliHtml).toContain('__gtM');
      expect(brotliHtml).toContain(`src="${localized(APP)}"`);
    } else {
      expect(brotliRes.headers.get('content-encoding')).toBe('br');
      expect(brotliRes.headers.get('content-length')).toBe(
        String(brotliPayload.byteLength)
      );
      expect(Buffer.from(await brotliRes.arrayBuffer())).toEqual(brotliPayload);
    }
  });

  it('handles mixed workerd deflate and auto-decoded gzip responses through one proxy automatically and via decodedBody callback', async () => {
    const noLiveStore = new MemoryAssetStore({
      chunks: {
        [APP]: APP_SOURCE,
        [LAZY]: LAZY_SOURCE,
        [VENDOR]: VENDOR_SOURCE,
      },
      headers: {
        '/_gt-headers/fr/apphead01.json': FR_APP_HEADER,
        '/_gt-headers/fr/lazyhead1.json': '["Page différée"]\n',
        '/_gt-headers/manifest.json': JSON.stringify(manifest),
      },
    });
    const deflatePayload = deflateSync(Buffer.from(SSR_DOCUMENT, 'utf8'));
    const gzipPayload = gzipSync(Buffer.from(SSR_DOCUMENT, 'utf8'));

    const server = createServer((req, res) => {
      if (req.url === '/fr/gzip') {
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'content-encoding': 'gzip',
          'content-length': String(gzipPayload.byteLength),
          etag: '"gz-fr"',
        });
        res.end(gzipPayload);
        return;
      }
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-encoding': 'deflate',
        'content-length': String(deflatePayload.byteLength),
        etag: req.url === '/fr/deflate' ? '"def-fr"' : '"def-en"',
      });
      res.end(deflatePayload);
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve)
    );
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('Expected TCP server address');
    }

    const originBase = `http://127.0.0.1:${address.port}`;
    // Simulates Cloudflare Workers (workerd) fetch(): gzip is auto-decoded while
    // retaining Content-Encoding, whereas deflate stays raw-encoded with response.url set.
    const workerdFetch = async (req: Request): Promise<Response> => {
      const targetUrl = `${originBase}${new URL(req.url).pathname}`;
      if (targetUrl.endsWith('/gzip')) {
        return fetch(targetUrl, { method: req.method });
      }
      return new Promise<Response>((resolve, reject) => {
        const clientReq = httpRequest(
          targetUrl,
          { method: req.method },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (chunk: Buffer) => chunks.push(chunk));
            res.on('end', () => {
              const headers = new Headers();
              for (const [key, value] of Object.entries(res.headers)) {
                if (Array.isArray(value)) {
                  for (const item of value) headers.append(key, item);
                } else if (value !== undefined) {
                  headers.set(key, value);
                }
              }
              const response = new Response(
                new Uint8Array(Buffer.concat(chunks)),
                {
                  status: res.statusCode ?? 200,
                  statusText: res.statusMessage ?? '',
                  headers,
                }
              );
              Object.defineProperty(response, 'url', { value: targetUrl });
              resolve(response);
            });
            res.on('error', reject);
          }
        );
        clientReq.on('error', reject);
        clientReq.end();
      });
    };

    try {
      // 1. Automatic Cloudflare Workers detection with liveSwitch: null
      vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
      try {
        const autoProxy = createTanStackStartProxy({ store: noLiveStore });
        const wrappedAuto = autoProxy.wrapFetch(workerdFetch);

        const defaultDeflate = await wrappedAuto(request('/en-deflate'));
        expect(defaultDeflate.headers.get('content-encoding')).toBe('deflate');
        expect(defaultDeflate.headers.get('content-length')).toBe(
          String(deflatePayload.byteLength)
        );
        expect(defaultDeflate.headers.get('etag')).toBe('"def-en"');
        const defaultDeflateBytes = Buffer.from(
          await defaultDeflate.arrayBuffer()
        );
        expect(defaultDeflateBytes).toEqual(deflatePayload);
        expect(inflateSync(defaultDeflateBytes).toString('utf8')).toBe(
          SSR_DOCUMENT
        );

        const localizedGzip = await wrappedAuto(request('/fr/gzip'));
        expect(localizedGzip.headers.get('content-encoding')).toBeNull();
        expect(localizedGzip.headers.get('content-length')).toBeNull();
        expect(localizedGzip.headers.get('etag')).toBeNull();
        expect(await localizedGzip.text()).toBe(LOCALIZED_DOCUMENT);

        const localizedDeflate = await wrappedAuto(request('/fr/deflate'));
        expect(localizedDeflate.headers.get('content-encoding')).toBeNull();
        expect(localizedDeflate.headers.get('content-length')).toBeNull();
        expect(localizedDeflate.headers.get('etag')).toBeNull();
        expect(await localizedDeflate.text()).toBe(LOCALIZED_DOCUMENT);
      } finally {
        vi.unstubAllGlobals();
      }

      // 2. Explicit per-response callback decodedBody on a single proxy
      const decodedBody = vi.fn(
        (_res: Response, encoding: 'gzip' | 'deflate' | 'br') =>
          encoding !== 'deflate'
      );
      const callbackProxy = createTanStackStartProxy({
        store: noLiveStore,
        decodedBody,
      });
      const wrappedCallback = callbackProxy.wrapFetch(workerdFetch);

      const cbDefaultDeflate = await wrappedCallback(request('/en-deflate'));
      expect(cbDefaultDeflate.headers.get('content-encoding')).toBe('deflate');
      expect(cbDefaultDeflate.headers.get('content-length')).toBe(
        String(deflatePayload.byteLength)
      );
      expect(cbDefaultDeflate.headers.get('etag')).toBe('"def-en"');
      const cbDefaultDeflateBytes = Buffer.from(
        await cbDefaultDeflate.arrayBuffer()
      );
      expect(cbDefaultDeflateBytes).toEqual(deflatePayload);
      expect(inflateSync(cbDefaultDeflateBytes).toString('utf8')).toBe(
        SSR_DOCUMENT
      );

      const cbLocalizedGzip = await wrappedCallback(request('/fr/gzip'));
      expect(cbLocalizedGzip.headers.get('content-encoding')).toBeNull();
      expect(cbLocalizedGzip.headers.get('content-length')).toBeNull();
      expect(cbLocalizedGzip.headers.get('etag')).toBeNull();
      expect(await cbLocalizedGzip.text()).toBe(LOCALIZED_DOCUMENT);

      const cbLocalizedDeflate = await wrappedCallback(request('/fr/deflate'));
      expect(cbLocalizedDeflate.headers.get('content-encoding')).toBeNull();
      expect(cbLocalizedDeflate.headers.get('content-length')).toBeNull();
      expect(cbLocalizedDeflate.headers.get('etag')).toBeNull();
      expect(await cbLocalizedDeflate.text()).toBe(LOCALIZED_DOCUMENT);

      expect(decodedBody).toHaveBeenCalledTimes(3);
      expect(decodedBody.mock.calls.map(([, enc]) => enc)).toEqual([
        'deflate',
        'gzip',
        'deflate',
      ]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
