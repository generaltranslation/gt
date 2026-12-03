import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import { build, createBuilder, preview as vitePreview } from 'vite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GTSpliceManifest } from '../../core/types';
import { defineManifest, manifestFromStore } from '../../manifest/manifest';
import { materializeStatic } from '../../static/static';
import { createGatsbyPlugin } from '../gatsby';
import { createFsAssetStore } from '../node';
import { gtEdgeVite, type VitePreviewServerLike } from '../vite';
import {
  APP,
  APP_SOURCE,
  FR_APP_HEADER,
  FR_LAZY_HEADER,
  LAZY,
  LAZY_SOURCE,
  SSR_DOCUMENT,
  VENDOR,
  VENDOR_SOURCE,
  buildFiles,
  clientFiles,
  headerFiles,
  localized,
  manifest,
  writeTree,
} from './spliceFixture';

const SPLICED_APP = APP_SOURCE.replace('["Hello"]', FR_APP_HEADER.trim());
const SPLICED_LAZY = LAZY_SOURCE.replace('["Lazy page"]', '["Page différée"]');

type Middleware = (
  req: IncomingMessage,
  res: ServerResponse,
  next: (error?: unknown) => void
) => void;

let workDir: string;
const servers: http.Server[] = [];

beforeEach(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), 'gt-edge-static-'));
});

afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map((server) => new Promise((resolve) => server.close(resolve)))
  );
  await rm(workDir, { recursive: true, force: true });
});

/** Serves `middleware`, answering what it passes on from `staticDir`, else with 418. */
function serve(middleware: Middleware, staticDir?: string): Promise<string> {
  const server = http.createServer((req, res) =>
    middleware(req, res, (error) => {
      const pathname = new URL(req.url!, 'http://x').pathname;
      const file =
        staticDir &&
        path.join(
          staticDir,
          pathname.endsWith('/') ? `${pathname}index.html` : pathname
        );
      if (!error && file && existsSync(file)) {
        res.end(readFileSync(file));
        return;
      }
      res.statusCode = error ? 500 : 418;
      res.end();
    })
  );
  servers.push(server);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve(`http://127.0.0.1:${port}`);
    });
  });
}

/** A build whose headers are under `/private-gt` instead of `/_gt-headers`. */
function privatePrefixFiles(): Record<string, string> {
  return {
    ...clientFiles(),
    'private-gt/fr/apphead01.json': FR_APP_HEADER,
    'private-gt/fr/lazyhead1.json': FR_LAZY_HEADER,
    'private-gt/manifest.json': JSON.stringify({
      ...manifest,
      headersPrefix: '/private-gt',
    }).replaceAll('/_gt-headers/', '/private-gt/'),
  };
}

function privateManifest() {
  return defineManifest(
    JSON.parse(privatePrefixFiles()['private-gt/manifest.json'])
  );
}

function readBuilt(dist: string, file: string): string {
  return readFileSync(path.join(dist, file.slice(1)), 'utf8');
}

describe('createGatsbyPlugin', () => {
  const site = () => ({
    store: { getState: () => ({ program: { directory: workDir } }) },
    reporter: { info: vi.fn() },
  });

  it('writes each locale into public/ after the build and deletes the headers directory', async () => {
    const publicDir = path.join(workDir, 'public');
    await writeTree(publicDir, buildFiles());
    const args = site();
    await createGatsbyPlugin().onPostBuild(args);

    expect(readBuilt(publicDir, localized(APP))).toBe(SPLICED_APP);
    expect(readBuilt(publicDir, localized(LAZY))).toBe(SPLICED_LAZY);
    expect(readBuilt(publicDir, localized(VENDOR))).toBe(VENDOR_SOURCE);
    expect(existsSync(path.join(publicDir, '_gt-headers'))).toBe(false);
    expect(readFileSync(path.join(publicDir, '_headers'), 'utf8')).toContain(
      'Cache-Control: public, max-age=31536000, immutable'
    );
    expect(args.reporter.info).toHaveBeenCalledTimes(1);
  });

  it("points each locale's prerendered pages at its chunks", async () => {
    const publicDir = path.join(workDir, 'public');
    await writeTree(publicDir, {
      ...buildFiles(),
      'about/index.html': SSR_DOCUMENT,
      'fr/about/index.html': SSR_DOCUMENT,
    });
    await createGatsbyPlugin().onPostBuild(site());

    const page = (file: string) =>
      readFileSync(path.join(publicDir, file), 'utf8');
    expect(page('fr/about/index.html')).toContain(`src="${localized(APP)}"`);
    expect(page('fr/about/index.html')).toContain(
      `href="${localized(VENDOR)}"`
    );
    expect(page('fr/about/index.html')).not.toContain(`"${LAZY}"`);
    expect(page('about/index.html')).toBe(SSR_DOCUMENT);
  });

  it('injects staticSlots live-switch runtime into default and localized Gatsby pages', async () => {
    const publicDir = path.join(workDir, 'public');
    const appId = 'appLayout01';
    const lazyId = 'lazyLayout2';
    const liveManifest = {
      ...manifest,
      liveSwitch: {},
      chunks: {
        [APP]: {
          id: appId,
          slots: 1,
          locales: {
            en: {
              hash: 'enlocale01',
              headerFile: '/_gt-headers/en/apphead01.json',
            },
            fr: manifest.chunks[APP].locales.fr,
          },
        },
        [LAZY]: {
          id: lazyId,
          slots: 1,
          locales: {
            en: {
              hash: 'enlocale01',
              headerFile: '/_gt-headers/en/lazyhead1.json',
            },
            fr: manifest.chunks[LAZY].locales.fr,
          },
        },
      },
    };
    await writeTree(publicDir, {
      'assets/app-abc123.js': `const __gt=__gtM("${appId}","en",["Hello"]);\nimport "./vendor-789xyz.js";\n`,
      'assets/lazy-def456.js': `const __gt=__gtM("${lazyId}","en",["Lazy page"]);\nexport const label = __gt[0];\n`,
      'assets/vendor-789xyz.js': VENDOR_SOURCE,
      '_gt-headers/en/apphead01.json': '["Hello"]\n',
      '_gt-headers/en/lazyhead1.json': '["Lazy page"]\n',
      '_gt-headers/fr/apphead01.json': FR_APP_HEADER,
      '_gt-headers/fr/lazyhead1.json': FR_LAZY_HEADER,
      '_gt-headers/manifest.json': JSON.stringify(liveManifest),
      'about/index.html': SSR_DOCUMENT,
      'fr/about/index.html': SSR_DOCUMENT,
    });
    await createGatsbyPlugin().onPostBuild(site());

    const page = (file: string) =>
      readFileSync(path.join(publicDir, file), 'utf8');
    expect(page('about/index.html')).toContain('<head><script>');
    expect(page('about/index.html')).not.toContain('"/_gt/switch"');
    expect(page('fr/about/index.html')).toContain('<head><script>');
    expect(page('fr/about/index.html')).toContain(`src="${localized(APP)}"`);
    expect(page('fr/about/index.html')).not.toContain('"/_gt/switch"');
    expect(
      readFileSync(path.join(publicDir, `_gt/slots/fr/${appId}.json`), 'utf8')
    ).toBe('["Bonjour"]');
  });

  it('replaces an existing compiler bootstrap in Gatsby static pages so only one direct-slot runtime remains', async () => {
    const publicDir = path.join(workDir, 'public');
    const appId = 'appLayout01';
    const lazyId = 'lazyLayout2';
    const liveManifest = {
      ...manifest,
      liveSwitch: {},
      chunks: {
        [APP]: {
          id: appId,
          slots: 1,
          locales: {
            en: {
              hash: 'enlocale01',
              headerFile: '/_gt-headers/en/apphead01.json',
            },
            fr: manifest.chunks[APP].locales.fr,
          },
        },
        [LAZY]: {
          id: lazyId,
          slots: 1,
          locales: {
            en: {
              hash: 'enlocale01',
              headerFile: '/_gt-headers/en/lazyhead1.json',
            },
            fr: manifest.chunks[LAZY].locales.fr,
          },
        },
      },
    };
    const preBootstrappedHtml = SSR_DOCUMENT.replace(
      '<head>',
      '<head><script>(function(){var W="/_gt/switch";window.__gtLive={s:function(){}};window.__gtR=function(){};})();</script>'
    );
    await writeTree(publicDir, {
      'assets/app-abc123.js': `const __gt=__gtM("${appId}","en",["Hello"]);\nimport "./vendor-789xyz.js";\n`,
      'assets/lazy-def456.js': `const __gt=__gtM("${lazyId}","en",["Lazy page"]);\nexport const label = __gt[0];\n`,
      'assets/vendor-789xyz.js': VENDOR_SOURCE,
      '_gt-headers/en/apphead01.json': '["Hello"]\n',
      '_gt-headers/en/lazyhead1.json': '["Lazy page"]\n',
      '_gt-headers/fr/apphead01.json': FR_APP_HEADER,
      '_gt-headers/fr/lazyhead1.json': FR_LAZY_HEADER,
      '_gt-headers/manifest.json': JSON.stringify(liveManifest),
      'index.html': preBootstrappedHtml,
      'fr/index.html': preBootstrappedHtml,
    });
    await createGatsbyPlugin().onPostBuild(site());

    const enHtml = readFileSync(path.join(publicDir, 'index.html'), 'utf8');
    const frHtml = readFileSync(path.join(publicDir, 'fr/index.html'), 'utf8');
    for (const html of [enHtml, frHtml]) {
      expect(html.split('__gtLive={')).toHaveLength(2);
      expect(html).toContain('"/_gt/slots"');
      expect(html).not.toContain('"/_gt/switch"');
    }
    expect(frHtml).toContain(`src="${localized(APP)}"`);
  });

  it('only checks the build in runtime mode', async () => {
    const publicDir = path.join(workDir, 'public');
    await writeTree(publicDir, buildFiles());
    await createGatsbyPlugin({ mode: 'runtime' }).onPostBuild(site());

    expect(existsSync(path.join(publicDir, '_gt-headers/manifest.json'))).toBe(
      true
    );
    expect(existsSync(path.join(publicDir, localized(APP).slice(1)))).toBe(
      false
    );
  });

  it('fails the build when a header does not fit its chunk', async () => {
    const publicDir = path.join(workDir, 'public');
    await writeTree(publicDir, {
      ...buildFiles(),
      '_gt-headers/fr/apphead01.json': '["Bonjour","de trop"]\n',
    });

    await expect(createGatsbyPlugin().onPostBuild(site())).rejects.toThrow(
      'has 2 slots, but the chunk has 1'
    );
  });

  it("serves a build's localized chunks from the dev server", async () => {
    await writeTree(path.join(workDir, 'public'), buildFiles());
    const app = express();
    createGatsbyPlugin().onCreateDevServer({ ...site(), app });
    const origin = await serve(app as unknown as Middleware);

    const chunk = await fetch(`${origin}${localized(APP)}`);
    expect(await chunk.text()).toBe(SPLICED_APP);
    expect((await fetch(`${origin}/_gt-headers/manifest.json`)).status).toBe(
      404
    );
  });

  it('serves localized chunks from the dev server under a custom headersPrefix', async () => {
    await writeTree(path.join(workDir, 'public'), privatePrefixFiles());
    const app = express();
    createGatsbyPlugin({ headersPrefix: '/private-gt' }).onCreateDevServer({
      ...site(),
      app,
    });
    const origin = await serve(app as unknown as Middleware);

    const chunk = await fetch(`${origin}${localized(APP)}`);
    expect(chunk.status).toBe(200);
    expect(await chunk.text()).toBe(SPLICED_APP);
    expect((await fetch(`${origin}/private-gt/manifest.json`)).status).toBe(
      404
    );
  });

  it('mounts nothing on the dev server without a build', () => {
    const use = vi.fn();
    createGatsbyPlugin().onCreateDevServer({ ...site(), app: { use } });

    expect(use).not.toHaveBeenCalled();
  });
});

describe('gtEdgeVite', () => {
  function preview(plugin: ReturnType<typeof gtEdgeVite>): Middleware {
    const middlewares: Middleware[] = [];
    const server: VitePreviewServerLike = {
      middlewares: { use: (middleware) => middlewares.push(middleware) },
    };
    plugin.configurePreviewServer(server);
    expect(middlewares).toHaveLength(1);
    return middlewares[0];
  }

  it("splices in vite preview, from the client environment's outDir", async () => {
    await writeTree(path.join(workDir, 'dist/client'), buildFiles());
    const plugin = gtEdgeVite();
    plugin.configResolved({
      root: workDir,
      build: { outDir: 'dist' },
      environments: { client: { build: { outDir: 'dist/client' } } },
    });
    const origin = await serve(preview(plugin));

    const chunk = await fetch(`${origin}${localized(APP)}`);
    expect(await chunk.text()).toBe(SPLICED_APP);
    expect(chunk.headers.get('vary')).toBeNull();
    expect((await fetch(`${origin}${localized(VENDOR)}`)).status).toBe(200);
    expect((await fetch(`${origin}/_gt-headers/manifest.json`)).status).toBe(
      404
    );
    // Everything else is left to Vite's static server
    expect((await fetch(`${origin}${APP}`)).status).toBe(418);
  });

  it('splices in vite preview under a custom headersPrefix', async () => {
    const dist = path.join(workDir, 'dist');
    await writeTree(dist, privatePrefixFiles());
    const plugin = gtEdgeVite({ headersPrefix: '/private-gt' });
    plugin.configResolved({ root: workDir, build: { outDir: 'dist' } });
    const origin = await serve(preview(plugin), dist);

    const chunk = await fetch(`${origin}${localized(APP)}`);
    expect(chunk.status).toBe(200);
    expect(await chunk.text()).toBe(SPLICED_APP);
    expect((await fetch(`${origin}/private-gt/manifest.json`)).status).toBe(
      404
    );
  });

  it('splices in vite preview once headersRoot holds the headers', async () => {
    const client = path.join(workDir, 'dist/client');
    await writeTree(client, clientFiles());
    await writeTree(
      path.join(workDir, 'dist/server/_gt-headers'),
      headerFiles()
    );
    const plugin = gtEdgeVite({ headersRoot: 'dist/server/_gt-headers' });
    plugin.configResolved({
      root: workDir,
      build: { outDir: 'dist/client' },
      environments: { client: { build: { outDir: 'dist/client' } } },
    });
    const origin = await serve(preview(plugin), client);

    const chunk = await fetch(`${origin}${localized(LAZY)}`);
    expect(chunk.status).toBe(200);
    expect(await chunk.text()).toBe(SPLICED_LAZY);
    expect(await (await fetch(`${origin}${APP}`)).text()).toBe(APP_SOURCE);
    for (const target of [
      '/_gt-headers/manifest.json',
      '/_gt-headers/fr/apphead01.json',
    ]) {
      expect((await fetch(`${origin}${target}`)).status).toBe(404);
    }
  });

  it('splices in vite preview from a manifestPath in the client build once headersRoot holds the headers', async () => {
    const client = path.join(workDir, 'dist/client');
    await writeTree(client, {
      ...clientFiles(),
      'app-manifest.json': JSON.stringify(manifest),
    });
    const { 'manifest.json': _manifest, ...headers } = headerFiles();
    await writeTree(path.join(workDir, 'dist/server/_gt-headers'), headers);
    const plugin = gtEdgeVite({
      headersRoot: 'dist/server/_gt-headers',
      manifestPath: '/app-manifest.json',
    });
    plugin.configResolved({ root: workDir, build: { outDir: 'dist/client' } });
    const origin = await serve(preview(plugin), client);

    const chunk = await fetch(`${origin}${localized(APP)}`);
    expect(chunk.status).toBe(200);
    expect(await chunk.text()).toBe(SPLICED_APP);
  });

  it.each([
    ['a manifest', 'dist/client/_gt-headers', () => defineManifest(manifest)],
    [
      'a manifest loader',
      'dist/server/_gt-headers',
      () => async () => defineManifest(manifest),
    ],
  ])(
    'splices in vite preview from %s with no manifest on disk',
    async (_name, headersDir, provider) => {
      const client = path.join(workDir, 'dist/client');
      await writeTree(client, clientFiles());
      const { 'manifest.json': _manifest, ...headers } = headerFiles();
      await writeTree(path.join(workDir, headersDir), headers);
      const plugin = gtEdgeVite({
        headersRoot: 'dist/server/_gt-headers',
        manifest: provider(),
      });
      plugin.configResolved({
        root: workDir,
        build: { outDir: 'dist/client' },
      });
      const origin = await serve(preview(plugin), client);

      const chunk = await fetch(`${origin}${localized(LAZY)}`);
      expect(chunk.status).toBe(200);
      expect(await chunk.text()).toBe(SPLICED_LAZY);
    }
  );

  it("serves each locale's chunks from disk in vite preview once the manifest is gone", async () => {
    const client = path.join(workDir, 'dist/client');
    await writeTree(client, {
      ...clientFiles(),
      [localized(LAZY).slice(1)]: SPLICED_LAZY,
    });
    const plugin = gtEdgeVite({ headersRoot: 'dist/server/_gt-headers' });
    plugin.configResolved({ root: workDir, build: { outDir: 'dist/client' } });
    const origin = await serve(preview(plugin), client);

    const chunk = await fetch(`${origin}${localized(LAZY)}`);
    expect(chunk.status).toBe(200);
    expect(await chunk.text()).toBe(SPLICED_LAZY);
  });

  it.each([
    ['a manifest', () => defineManifest(manifest)],
    ['a manifest loader', () => async () => defineManifest(manifest)],
  ])(
    "serves each locale's chunks from disk in vite preview given %s once the headers are gone",
    async (_name, provider) => {
      const client = path.join(workDir, 'dist/client');
      await writeTree(client, buildFiles());
      await materializeStatic({
        distDir: client,
        manifestPath: '/_gt-headers/manifest.json',
      });
      const plugin = gtEdgeVite({
        headersRoot: 'dist/server/_gt-headers',
        manifest: provider(),
      });
      plugin.configResolved({
        root: workDir,
        build: { outDir: 'dist/client' },
      });
      const origin = await serve(preview(plugin), client);

      const chunk = await fetch(`${origin}${localized(LAZY)}`);
      expect(chunk.status).toBe(200);
      expect(await chunk.text()).toBe(SPLICED_LAZY);
    }
  );

  it.each([
    ['build: static', 'static' as const],
    ['the default build', false as const],
  ])(
    'serves a static build from disk in vite preview with %s and a manifest loader reading that build',
    async (_name, build) => {
      const client = path.join(workDir, 'dist/client');
      await writeTree(client, {
        ...buildFiles(),
        'index.html': '<p>Accueil</p>',
      });
      await materializeStatic({
        distDir: client,
        manifestPath: '/_gt-headers/manifest.json',
      });
      const plugin = gtEdgeVite({
        build,
        manifest: manifestFromStore(createFsAssetStore({ root: client })),
      });
      plugin.configResolved({
        root: workDir,
        build: { outDir: 'dist/client' },
      });
      const origin = await serve(preview(plugin), client);

      const home = await fetch(`${origin}/`);
      expect(home.status).toBe(200);
      expect(await home.text()).toBe('<p>Accueil</p>');
      const chunk = await fetch(`${origin}${localized(LAZY)}`);
      expect(chunk.status).toBe(200);
      expect(await chunk.text()).toBe(SPLICED_LAZY);
      expect((await fetch(`${origin}/_gt-headers/manifest.json`)).status).toBe(
        404
      );
    }
  );

  it('protects a custom headersPrefix supplied by a manifest loader in build: static preview and surfaces non-missing provider errors', async () => {
    const client = path.join(workDir, 'dist/client');
    await writeTree(client, {
      'index.html': '<p>Accueil</p>',
      'private-gt/secret.json': '["secret"]',
    });
    const plugin = gtEdgeVite({
      build: 'static',
      manifest: async () => privateManifest(),
    });
    plugin.configResolved({
      root: workDir,
      build: { outDir: 'dist/client' },
    });
    const origin = await serve(preview(plugin), client);
    expect((await fetch(`${origin}/`)).status).toBe(200);
    expect((await fetch(`${origin}/private-gt/secret.json`)).status).toBe(404);

    const broken = gtEdgeVite({
      manifest: async () => {
        throw new Error('upstream manifest error');
      },
    });
    broken.configResolved({
      root: workDir,
      build: { outDir: 'dist/client' },
    });
    const brokenOrigin = await serve(preview(broken), client);
    expect((await fetch(`${brokenOrigin}/`)).status).toBe(500);
  });

  it('serves materialized builds when a JSON-import manifest provider throws ERR_MODULE_NOT_FOUND, but surfaces unrelated ENOENT errors', async () => {
    const client = path.join(workDir, 'dist/client');
    await writeTree(client, {
      ...buildFiles(),
      'index.html': '<p>Accueil</p>',
    });
    await materializeStatic({
      distDir: client,
      manifestPath: '/_gt-headers/manifest.json',
    });
    const missingManifestPath = path.join(client, '_gt-headers/manifest.json');
    const jsonImportPlugin = gtEdgeVite({
      manifest: async () => {
        const mod = (await import(pathToFileURL(missingManifestPath).href, {
          with: { type: 'json' },
        })) as { default: GTSpliceManifest };
        return mod.default;
      },
    });
    jsonImportPlugin.configResolved({
      root: workDir,
      build: { outDir: 'dist/client' },
    });
    const origin = await serve(preview(jsonImportPlugin), client);
    expect((await fetch(`${origin}/`)).status).toBe(200);
    const chunk = await fetch(`${origin}${localized(LAZY)}`);
    expect(chunk.status).toBe(200);
    expect(await chunk.text()).toBe(SPLICED_LAZY);

    const unrelatedMissing = gtEdgeVite({
      manifest: async () => {
        const raw = await readFile(
          path.join(workDir, 'release-selector.json'),
          'utf8'
        );
        return JSON.parse(raw) as GTSpliceManifest;
      },
    });
    unrelatedMissing.configResolved({
      root: workDir,
      build: { outDir: 'dist/client' },
    });
    const errorOrigin = await serve(preview(unrelatedMissing), client);
    expect((await fetch(`${errorOrigin}/`)).status).toBe(500);

    const relativeManifest = path.relative(
      process.cwd(),
      path.join(workDir, 'dist/server/gt/manifest.json')
    );
    const relativeMoved = gtEdgeVite({
      headersRoot: 'dist/server/gt',
      manifest: async () =>
        JSON.parse(
          await readFile(relativeManifest, 'utf8')
        ) as GTSpliceManifest,
    });
    relativeMoved.configResolved({
      root: workDir,
      build: { outDir: 'dist/client' },
    });
    const relativeOrigin = await serve(preview(relativeMoved), client);
    expect((await fetch(`${relativeOrigin}/`)).status).toBe(200);
    const relativeChunk = await fetch(`${relativeOrigin}${localized(LAZY)}`);
    expect(relativeChunk.status).toBe(200);
    expect(await relativeChunk.text()).toBe(SPLICED_LAZY);

    const missingSidecar = gtEdgeVite({
      manifest: async () =>
        JSON.parse(
          await readFile(`${missingManifestPath}.sha256`, 'utf8')
        ) as GTSpliceManifest,
    });
    missingSidecar.configResolved({
      root: workDir,
      build: { outDir: 'dist/client' },
    });
    const sidecarOrigin = await serve(preview(missingSidecar), client);
    expect((await fetch(`${sidecarOrigin}/`)).status).toBe(500);
  });

  it('resolves relative CommonJS require() manifest providers from the requiring module directory when preview runs from another directory', async () => {
    const appDir = path.join(workDir, 'apps/web');
    const client = path.join(appDir, 'dist/client');
    await writeTree(appDir, {
      'dist/client/index.html': '<p>Accueil</p>',
      ...Object.fromEntries(
        Object.entries(buildFiles()).map(([file, content]) => [
          `dist/client/${file}`,
          content,
        ])
      ),
      'provider.cjs':
        "module.exports = () => require('./dist/client/_gt-headers/manifest.json');\n",
      'extensionless-provider.cjs':
        "module.exports = () => require('./dist/client/_gt-headers/manifest');\n",
      'moved-provider.cjs':
        "module.exports = () => require('./dist/server/gt/manifest.json');\n",
      'unrelated-provider.cjs':
        "module.exports = () => require('./other.json');\n",
      'sidecar-provider.cjs':
        "module.exports = () => require('./dist/client/_gt-headers/manifest.json.sha256');\n",
      'js-provider.cjs':
        "module.exports = () => require('./dist/client/_gt-headers/manifest.js');\n",
    });
    await materializeStatic({
      distDir: client,
      manifestPath: '/_gt-headers/manifest.json',
    });

    const requireFromTest = createRequire(import.meta.url);
    for (const file of ['provider.cjs', 'extensionless-provider.cjs']) {
      const loadManifest = requireFromTest(
        path.join(appDir, file)
      ) as () => GTSpliceManifest;
      const previewServer = await vitePreview({
        root: appDir,
        configFile: false,
        logLevel: 'silent',
        build: { outDir: 'dist/client' },
        preview: { host: '127.0.0.1', port: 0, strictPort: false },
        plugins: [gtEdgeVite({ manifest: loadManifest })],
      });
      try {
        const origin = previewServer.resolvedUrls?.local[0]?.replace(/\/$/, '');
        expect(origin).toBeDefined();
        const home = await fetch(`${origin}/`);
        expect(home.status).toBe(200);
        expect(await home.text()).toBe('<p>Accueil</p>');
        const chunk = await fetch(`${origin}${localized(LAZY)}`);
        expect(chunk.status).toBe(200);
        expect(await chunk.text()).toBe(SPLICED_LAZY);
        expect(
          (await fetch(`${origin}/_gt-headers/manifest.json`)).status
        ).toBe(404);
      } finally {
        await previewServer.close();
      }
    }

    const loadMoved = requireFromTest(
      path.join(appDir, 'moved-provider.cjs')
    ) as () => GTSpliceManifest;
    const movedPlugin = gtEdgeVite({
      headersRoot: 'dist/server/gt',
      manifest: loadMoved,
    });
    movedPlugin.configResolved({
      root: appDir,
      build: { outDir: 'dist/client' },
    });
    const movedOrigin = await serve(preview(movedPlugin), client);
    expect((await fetch(`${movedOrigin}/`)).status).toBe(200);
    const movedChunk = await fetch(`${movedOrigin}${localized(LAZY)}`);
    expect(movedChunk.status).toBe(200);
    expect(await movedChunk.text()).toBe(SPLICED_LAZY);

    for (const file of [
      'unrelated-provider.cjs',
      'sidecar-provider.cjs',
      'js-provider.cjs',
    ]) {
      const loadBroken = requireFromTest(
        path.join(appDir, file)
      ) as () => GTSpliceManifest;
      const brokenPlugin = gtEdgeVite({ manifest: loadBroken });
      brokenPlugin.configResolved({
        root: appDir,
        build: { outDir: 'dist/client' },
      });
      const brokenOrigin = await serve(preview(brokenPlugin), client);
      expect((await fetch(`${brokenOrigin}/`)).status).toBe(500);
    }
  });

  it.each([
    ['a manifest', 'dist/client/private-gt', () => privateManifest()],
    [
      'a manifest loader',
      'dist/client/private-gt',
      () => async () => privateManifest(),
    ],
    ['a manifest', 'dist/server/_gt-headers', () => privateManifest()],
    [
      'a manifest loader',
      'dist/server/_gt-headers',
      () => async () => privateManifest(),
    ],
  ])(
    'splices in vite preview under the headersPrefix that %s names, with the headers in %s',
    async (_name, headersDir, provider) => {
      const client = path.join(workDir, 'dist/client');
      await writeTree(client, clientFiles());
      await writeTree(path.join(workDir, headersDir), {
        'fr/apphead01.json': FR_APP_HEADER,
        'fr/lazyhead1.json': FR_LAZY_HEADER,
      });
      const plugin = gtEdgeVite({
        headersRoot: 'dist/server/_gt-headers',
        manifest: provider(),
      });
      plugin.configResolved({
        root: workDir,
        build: { outDir: 'dist/client' },
      });
      const origin = await serve(preview(plugin), client);

      const chunk = await fetch(`${origin}${localized(LAZY)}`);
      expect(chunk.status).toBe(200);
      expect(await chunk.text()).toBe(SPLICED_LAZY);
      expect(await (await fetch(`${origin}${localized(APP)}`)).text()).toBe(
        SPLICED_APP
      );
      expect(
        (await fetch(`${origin}/private-gt/fr/apphead01.json`)).status
      ).toBe(404);
    }
  );

  it.each([
    ['a manifest', () => privateManifest()],
    ['a manifest loader', () => async () => privateManifest()],
  ])(
    "serves each locale's chunks from disk in vite preview given %s naming a headersPrefix once the headers are gone",
    async (_name, provider) => {
      const client = path.join(workDir, 'dist/client');
      await writeTree(client, privatePrefixFiles());
      await materializeStatic({
        distDir: client,
        manifestPath: '/private-gt/manifest.json',
      });
      expect(existsSync(path.join(client, 'private-gt'))).toBe(false);
      const plugin = gtEdgeVite({
        headersRoot: 'dist/server/_gt-headers',
        manifest: provider(),
      });
      plugin.configResolved({
        root: workDir,
        build: { outDir: 'dist/client' },
      });
      const origin = await serve(preview(plugin), client);

      const chunk = await fetch(`${origin}${localized(LAZY)}`);
      expect(chunk.status).toBe(200);
      expect(await chunk.text()).toBe(SPLICED_LAZY);
    }
  );

  async function closeBundle(
    plugin: ReturnType<typeof gtEdgeVite>,
    consumer: 'client' | 'server'
  ) {
    await plugin.closeBundle.handler.call({
      environment: {
        config: { root: workDir, consumer, build: { outDir: 'dist' } },
      },
    });
  }

  it('writes each locale after a client build with build: static', async () => {
    const dist = path.join(workDir, 'dist');
    await writeTree(dist, buildFiles());
    const plugin = gtEdgeVite({ build: 'static' });
    await closeBundle(plugin, 'server');
    expect(existsSync(path.join(dist, '_gt-headers'))).toBe(true);

    await closeBundle(plugin, 'client');
    expect(readBuilt(dist, localized(LAZY))).toBe(SPLICED_LAZY);
    expect(existsSync(path.join(dist, '_gt-headers'))).toBe(false);
  });

  it('checks a client build with build: verify', async () => {
    const dist = path.join(workDir, 'dist');
    await writeTree(dist, buildFiles());
    await writeFile(path.join(dist, LAZY.slice(1)), 'export const lazy = 1;\n');

    await expect(
      closeBundle(gtEdgeVite({ build: 'verify' }), 'client')
    ).rejects.toThrow('failed verification');
  });

  it.each([
    ['by default', {}, buildFiles],
    ['a build that does not splice', { build: 'verify' as const }, clientFiles],
  ])('leaves %s alone', async (_name, options, files) => {
    const dist = path.join(workDir, 'dist');
    await writeTree(dist, files());
    await closeBundle(gtEdgeVite(options), 'client');

    expect(existsSync(path.join(dist, '_gt'))).toBe(false);
  });
  async function closeTwoOutputs(plugin: ReturnType<typeof gtEdgeVite>) {
    await plugin.closeBundle.handler.call({
      environment: {
        config: {
          root: workDir,
          consumer: 'client',
          build: {
            outDir: 'dist',
            rollupOptions: { output: [{ dir: 'out-a' }, { dir: 'out-b' }] },
          },
        },
      },
    });
  }

  it('refuses to move the headers of a client build with several output directories', async () => {
    const outputs = ['out-a', 'out-b'].map((dir) => path.join(workDir, dir));
    for (const output of outputs) await writeTree(output, buildFiles());

    await expect(
      closeTwoOutputs(gtEdgeVite({ headersRoot: 'dist/server/_gt-headers' }))
    ).rejects.toThrow('several client output directories');
    for (const output of outputs) {
      expect(existsSync(path.join(output, '_gt-headers/manifest.json'))).toBe(
        true
      );
    }
    expect(existsSync(path.join(workDir, 'dist/server'))).toBe(false);
  });

  it('writes each locale into every client output directory with build: static even when headersRoot is set', async () => {
    const outputs = ['out-a', 'out-b'].map((dir) => path.join(workDir, dir));
    for (const output of outputs) await writeTree(output, buildFiles());

    await closeTwoOutputs(
      gtEdgeVite({ build: 'static', headersRoot: 'dist/server/_gt-headers' })
    );
    for (const output of outputs) {
      expect(readBuilt(output, localized(LAZY))).toBe(SPLICED_LAZY);
      expect(existsSync(path.join(output, '_gt-headers'))).toBe(false);
    }
    expect(existsSync(path.join(workDir, 'dist/server'))).toBe(false);
  });

  it('serves a static build from disk in vite preview, and never its headers', async () => {
    const dist = path.join(workDir, 'dist');
    await writeTree(dist, buildFiles());
    const plugin = gtEdgeVite({ build: 'static' });
    plugin.configResolved({ root: workDir, build: { outDir: 'dist' } });
    await closeBundle(plugin, 'client');
    await writeTree(dist, { '_gt-headers/manifest.json': '{}' });
    const origin = await serve(preview(plugin), dist);

    const chunk = await fetch(`${origin}${localized(LAZY)}`);
    expect(chunk.status).toBe(200);
    expect(await chunk.text()).toBe(SPLICED_LAZY);
    expect((await fetch(`${origin}/_gt-headers/manifest.json`)).status).toBe(
      404
    );
    expect((await fetch(`${origin}/%5Fgt-headers/manifest.json`)).status).toBe(
      404
    );
  });

  it('strips a non-root base in vite preview', async () => {
    await writeTree(path.join(workDir, 'dist'), buildFiles());
    const plugin = gtEdgeVite();
    plugin.configResolved({
      root: workDir,
      base: '/app/',
      build: { outDir: 'dist' },
    });
    const origin = await serve(preview(plugin));

    expect(
      (await fetch(`${origin}/app/_gt-headers/manifest.json`)).status
    ).toBe(404);
    expect(
      (await fetch(`${origin}/app/%5Fgt-headers/fr/apphead01.json`)).status
    ).toBe(404);
    expect(await (await fetch(`${origin}/app${localized(APP)}`)).text()).toBe(
      SPLICED_APP
    );
  });

  it('moves the headers out of the client build right after a build without buildApp', async () => {
    const client = path.join(workDir, 'dist/client');
    await writeTree(client, buildFiles());
    const plugin = gtEdgeVite({ headersRoot: 'dist/server/_gt-headers' });
    plugin.configResolved({
      root: workDir,
      build: { outDir: 'dist/client' },
      environments: {
        client: { build: { outDir: 'dist/client' } },
        ssr: { build: { outDir: 'dist/server' } },
      },
    });
    await plugin.closeBundle.handler.call({
      environment: {
        name: 'client',
        config: {
          root: workDir,
          consumer: 'client',
          build: { outDir: 'dist/client' },
        },
      },
    });

    expect(
      existsSync(path.join(workDir, 'dist/server/_gt-headers/manifest.json'))
    ).toBe(true);
    expect(existsSync(path.join(client, '_gt-headers'))).toBe(false);
  });

  type TestBuilder = {
    environments: Record<string, unknown>;
    build(environment: unknown): Promise<unknown>;
  };
  const buildsLater = (environment: string) => ({
    name: `builds-${environment}-later`,
    buildApp: {
      order: 'post' as const,
      async handler(builder: TestBuilder) {
        await builder.build(builder.environments[environment]);
      },
    },
  });

  const buildsFirst = (environment: string) => ({
    name: `builds-${environment}-first`,
    buildApp: {
      order: 'pre' as const,
      async handler(builder: TestBuilder) {
        await builder.build(builder.environments[environment]);
      },
    },
  });

  const closesTogether = (environments: number) => {
    let closed = 0;
    let allClosed: () => void;
    const together = new Promise<void>((resolve) => {
      allClosed = resolve;
    });
    return {
      name: 'closes-together',
      closeBundle: {
        order: 'post' as const,
        sequential: true as const,
        async handler() {
          closed += 1;
          if (closed === environments) allClosed();
          await together;
        },
      },
    };
  };

  it.each([
    ['vite.build()', { run: 'build' as const }],
    ['a single-environment vite build', { run: 'legacy' as const }],
    ['an app build without a builder option', {}],
    ['the default app build', { builder: {} }],
    [
      'an app build that builds each environment',
      {
        builder: {
          buildApp: async (builder: TestBuilder) => {
            await builder.build(builder.environments.client);
            await builder.build(builder.environments.ssr);
          },
        },
      },
    ],
    [
      'an app build that builds the client before a later plugin builds the server',
      {
        builder: {
          buildApp: async (builder: TestBuilder) => {
            await builder.build(builder.environments.client);
          },
        },
        plugins: [buildsLater('ssr')],
      },
    ],
    [
      'an app build that builds the server before a later plugin builds the client',
      {
        builder: {
          buildApp: async (builder: TestBuilder) => {
            await builder.build(builder.environments.ssr);
          },
        },
        plugins: [buildsLater('client')],
      },
    ],
    [
      'an app build that builds the client and server in parallel',
      {
        builder: {
          buildApp: async (builder: TestBuilder) => {
            await Promise.all([
              builder.build(builder.environments.client),
              builder.build(builder.environments.ssr),
            ]);
          },
        },
        plugins: [closesTogether(2)],
      },
    ],
    [
      'an app build that skips an environment writing elsewhere',
      {
        builder: {
          buildApp: async (builder: TestBuilder) => {
            await builder.build(builder.environments.client);
            await builder.build(builder.environments.ssr);
          },
        },
        worker: true,
      },
    ],
    [
      'an earlier buildApp hook builds the server and the app build the client',
      {
        builder: {
          buildApp: async (builder: TestBuilder) => {
            await builder.build(builder.environments.client);
          },
        },
        earlyPlugins: [buildsFirst('ssr')],
      },
    ],
    [
      'an earlier buildApp hook builds the client and the app build the server',
      {
        builder: {
          buildApp: async (builder: TestBuilder) => {
            await builder.build(builder.environments.ssr);
          },
        },
        earlyPlugins: [buildsFirst('client')],
      },
    ],
    [
      'an app build that builds only the client',
      {
        builder: {
          buildApp: async (builder: TestBuilder) => {
            await builder.build(builder.environments.client);
          },
        },
        serverFiles: ['_gt-headers'],
      },
    ],
    [
      'an app build whose server writes to an output dir other than its outDir',
      {
        builder: {
          buildApp: async (builder: TestBuilder) => {
            await builder.build(builder.environments.client);
            await builder.build(builder.environments.ssr);
          },
        },
        ssrBuild: (root: string) => ({
          outDir: 'dist/nominal',
          rollupOptions: { output: { dir: path.join(root, 'dist/server') } },
        }),
      },
    ],
  ])(
    'moves the headers out of the client build after %s, with a plugin per environment',
    async (
      _name,
      {
        run = 'app',
        builder,
        plugins = [],
        earlyPlugins = [],
        worker = false,
        ssrBuild = () => ({ outDir: 'dist/server' }),
        serverFiles = ['_gt-headers', 'server.mjs'],
      }: {
        run?: 'app' | 'build' | 'legacy';
        builder?: object;
        plugins?: object[];
        earlyPlugins?: object[];
        worker?: boolean;
        ssrBuild?: (root: string) => object;
        serverFiles?: string[];
      }
    ) => {
      await writeTree(workDir, {
        'src/client.js': 'export const client = 1;\n',
        'src/server.js': 'export const server = 1;\n',
        'vite.config.mjs':
          'export default { plugins: globalThis.__gtEdgeVitePlugins() };\n',
      });
      const createPlugins = vi.fn(() => [
        ...earlyPlugins,
        gtEdgeVite({ headersRoot: 'dist/server/_gt-headers' }),
        {
          name: 'emit-headers',
          generateBundle(this: {
            environment: { name: string };
            emitFile(file: object): void;
          }) {
            if (this.environment.name !== 'client') return;
            for (const [file, source] of Object.entries(headerFiles())) {
              this.emitFile({
                type: 'asset',
                fileName: `_gt-headers/${file}`,
                source,
              });
            }
          },
        },
        ...plugins,
      ]);
      Object.assign(globalThis, { __gtEdgeVitePlugins: createPlugins });
      const config = {
        root: workDir,
        configFile: path.join(workDir, 'vite.config.mjs'),
        logLevel: 'silent' as const,
        builder,
        environments: {
          client: {
            build: {
              outDir: 'dist/client',
              rollupOptions: { input: path.join(workDir, 'src/client.js') },
            },
          },
          ssr: {
            build: {
              ...ssrBuild(workDir),
              ssr: path.join(workDir, 'src/server.js'),
            },
          },
          ...(worker && {
            worker: {
              build: {
                outDir: 'dist/worker',
                ssr: path.join(workDir, 'src/server.js'),
              },
            },
          }),
        },
      };
      try {
        if (run === 'build') {
          await build(config);
        } else {
          const vite = await createBuilder(
            config,
            run === 'legacy' ? null : undefined
          );
          await vite.buildApp();
        }
      } finally {
        Reflect.deleteProperty(globalThis, '__gtEdgeVitePlugins');
      }

      const moved = path.join(workDir, 'dist/server/_gt-headers');
      expect(readFileSync(path.join(moved, 'manifest.json'), 'utf8')).toBe(
        JSON.stringify(manifest)
      );
      expect(readFileSync(path.join(moved, 'fr/apphead01.json'), 'utf8')).toBe(
        FR_APP_HEADER
      );
      expect(readdirSync(path.join(workDir, 'dist/server')).sort()).toEqual(
        run === 'app' ? serverFiles : ['_gt-headers']
      );
      expect(readdirSync(path.join(workDir, 'dist')).sort()).toEqual([
        'client',
        'server',
      ]);
      expect(existsSync(path.join(workDir, 'dist/client/_gt-headers'))).toBe(
        false
      );
      if (run === 'app') {
        expect(createPlugins.mock.calls.length).toBeGreaterThan(1);
      }
    }
  );

  /** Builds the client in an earlier `buildApp` hook, then a server that writes `assets/server.txt` without emptying its outDir. */
  async function buildClientEarlyThenServer(clientHeaders: boolean) {
    await writeTree(workDir, {
      'src/client.js': 'export const client = 1;\n',
      'src/server.js': 'export const server = 1;\n',
    });
    const vite = await createBuilder({
      root: workDir,
      configFile: false,
      logLevel: 'silent',
      plugins: [
        buildsFirst('client'),
        gtEdgeVite({ headersRoot: 'dist/server/assets' }),
        {
          name: 'emit-files',
          generateBundle(this: {
            environment: { name: string };
            emitFile(file: object): void;
          }) {
            if (this.environment.name === 'ssr') {
              this.emitFile({
                type: 'asset',
                fileName: 'assets/server.txt',
                source: 'server',
              });
              return;
            }
            if (!clientHeaders) return;
            for (const [file, source] of Object.entries(headerFiles())) {
              this.emitFile({
                type: 'asset',
                fileName: `_gt-headers/${file}`,
                source,
              });
            }
          },
        },
      ],
      builder: {
        buildApp: async (builder) => {
          await builder.build(builder.environments.ssr);
        },
      },
      environments: {
        client: {
          build: {
            outDir: 'dist/client',
            rollupOptions: { input: path.join(workDir, 'src/client.js') },
          },
        },
        ssr: {
          build: {
            outDir: 'dist/server',
            emptyOutDir: false,
            ssr: path.join(workDir, 'src/server.js'),
          },
        },
      },
    });
    await vite.buildApp();
  }

  it('leaves files it did not move in headersRoot when an earlier buildApp hook builds a client without headers', async () => {
    await writeTree(workDir, { 'dist/server/assets/keep.txt': 'keep' });
    await buildClientEarlyThenServer(false);

    const assets = path.join(workDir, 'dist/server/assets');
    expect(readFileSync(path.join(assets, 'keep.txt'), 'utf8')).toBe('keep');
    expect(readdirSync(assets).sort()).toEqual(['keep.txt', 'server.txt']);
  });

  it('keeps the headers it set aside when it cannot put them back', async () => {
    await expect(buildClientEarlyThenServer(true)).rejects.toThrow(
      'it holds files gt-edge did not write'
    );

    const dist = path.join(workDir, 'dist');
    const [stage] = readdirSync(dist).filter((entry) =>
      entry.startsWith('.gt-edge-stage-')
    );
    expect(
      readFileSync(path.join(dist, stage, 'headers/manifest.json'), 'utf8')
    ).toBe(JSON.stringify(manifest));
  });
});
