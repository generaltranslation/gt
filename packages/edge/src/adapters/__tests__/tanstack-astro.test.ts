import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryLruCache } from '../../caches/caches';
import { MemoryAssetStore } from '../../stores/memoryStore';
import { createAstroMiddleware } from '../astro';
import { createAstroNodeMiddleware, gtEdgeAstro } from '../astroIntegration';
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
    ['a compressed document', '/fr/about', { 'content-encoding': 'br' }],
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
