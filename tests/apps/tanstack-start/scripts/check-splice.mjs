// Builds this app with delivery: 'splice' twice, checks the builds match,
// serves its static files in front of gt-edge/tanstack-start as a host does,
// and loads it in Chromium.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createFsAssetStore } from 'gt-edge/node';
import { verifyBuildOutput } from 'gt-edge/static';
import { createTanStackStartProxy } from 'gt-edge/tanstack-start';
import { chromium } from 'playwright-core';

const appRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const clientDir = path.join(appRoot, 'dist/client');
const serverDir = path.join(appRoot, 'dist/server');
// gtEdgeVite({ headersRoot }) moves the headers here, where no host serves them
const headersDir = path.join(serverDir, '_gt-headers');
const IMMUTABLE = 'public, max-age=31536000, immutable';

const MIME_TYPES = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function build() {
  const result = spawnSync(
    process.execPath,
    [path.join(appRoot, 'node_modules/vite/bin/vite.js'), 'build'],
    {
      cwd: appRoot,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        GT_DELIVERY: 'splice',
        GT_TEST_CONFIG: 'gt.config.locale-routing.json',
      },
      encoding: 'utf8',
    }
  );
  if (result.status !== 0) {
    throw new Error(`vite build failed:\n${result.stdout}\n${result.stderr}`);
  }
}

function readTree(dir, at = dir, files = {}) {
  if (!fs.existsSync(at)) return files;
  for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
    const file = path.join(at, entry.name);
    if (entry.isDirectory()) readTree(dir, file, files);
    else
      files[path.relative(dir, file).split(path.sep).join('/')] =
        fs.readFileSync(file, 'utf8');
  }
  return files;
}

function toRequest(req, origin) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      headers.append(name, item);
    }
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  return new Request(new URL(req.url, origin), {
    method: req.method,
    headers,
    body: hasBody ? Readable.toWeb(req) : undefined,
    duplex: hasBody ? 'half' : undefined,
  });
}

async function writeResponse(res, response) {
  res.statusCode = response.status;
  for (const [name, value] of response.headers) {
    if (name !== 'set-cookie') res.setHeader(name, value);
  }
  const cookies = response.headers.getSetCookie();
  if (cookies.length) res.setHeader('set-cookie', cookies);
  if (!response.body) {
    res.end();
    return;
  }
  for await (const piece of response.body) res.write(piece);
  res.end();
}

/** The client build's static files, then `fetch`, as a host serves them. */
function serveApp(fetch) {
  return async (request) => {
    const { pathname } = new URL(request.url);
    const file = path.join(clientDir, decodeURIComponent(pathname));
    if (
      pathname !== '/' &&
      file.startsWith(clientDir + path.sep) &&
      fs.existsSync(file) &&
      fs.statSync(file).isFile()
    ) {
      return new Response(fs.readFileSync(file), {
        headers: {
          'content-type':
            MIME_TYPES[path.extname(file)] ?? 'application/octet-stream',
        },
      });
    }
    return fetch(request);
  };
}

async function startServer(fetch) {
  const server = http.createServer((req, res) => {
    const origin = `http://${req.headers.host}`;
    fetch(toRequest(req, origin))
      .then((response) => writeResponse(res, response))
      .catch((error) => {
        console.error(error);
        res.statusCode = 500;
        res.end();
      });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

function relativeImports(code) {
  const specifiers = new Set();
  for (const match of code.matchAll(
    /(?:from|import)\s*\(?\s*["'](\.\.?\/[^"']+\.js)["']/g
  )) {
    specifiers.add(match[1]);
  }
  return [...specifiers];
}

console.log('Building tanstack-start with delivery: splice (1/2)...');
build();
const first = readTree(clientDir);
const firstServer = readTree(serverDir);
console.log('Building tanstack-start with delivery: splice (2/2)...');
build();
for (const [name, dir, before] of [
  ['client', clientDir, first],
  ['server', serverDir, firstServer],
]) {
  const after = readTree(dir);
  assert.deepEqual(
    Object.keys(after).sort(),
    Object.keys(before).sort(),
    `Back-to-back builds wrote different ${name} files`
  );
  for (const [file, contents] of Object.entries(before)) {
    assert.equal(
      after[file],
      contents,
      `${name} ${file} differs between builds`
    );
  }
  console.log(
    `  ${Object.keys(before).length} ${name} files identical across builds`
  );
}

assert.ok(
  !Object.keys(first).some((file) => file.startsWith('_gt-headers/')),
  'dist/client still holds the headers'
);
const manifest = JSON.parse(firstServer['_gt-headers/manifest.json']);
assert.equal(manifest.routing, 'path');
assert.equal(manifest.enableI18nCookieName, 'app.i18n');
assert.deepEqual(manifest.documents, {});
const chunkFiles = Object.keys(manifest.chunks);
assert.ok(chunkFiles.length > 0, 'No chunk was spliced');
assert.ok(
  manifest.passthroughChunks.length > 0,
  'No untranslated chunk is listed in passthroughChunks'
);
const localeHashes = {};
for (const locale of ['fr', 'zh']) {
  const hashes = new Set(
    chunkFiles.map((file) => manifest.chunks[file].locales[locale].hash)
  );
  assert.equal(hashes.size, 1, `${locale} chunks do not share one hash`);
  localeHashes[locale] = [...hashes][0];
}
assert.ok(
  manifest.liveSwitch !== null,
  'liveSwitch should be enabled by default'
);
for (const file of chunkFiles) {
  assert.match(
    first[file.slice(1)],
    /^const __gt=__gtM\("[A-Za-z0-9_-]{16}","en",\[[^\n]*\]\);\n/,
    `${file} does not start with its liveSwitch header`
  );
  assert.ok(manifest.chunks[file].id, `${file} missing chunk id`);
  assert.ok(
    manifest.chunks[file].locales.en,
    `${file} missing defaultLocale header entry`
  );
}
for (const file of Object.keys(first).filter(
  (name) => name.startsWith('assets/') && name.endsWith('.js')
)) {
  assert.ok(
    !first[file].includes('@gt/slot:'),
    `${file} kept a slot placeholder`
  );
}
for (const [file, code] of Object.entries(firstServer).filter(([name]) =>
  /\.[cm]?js$/.test(name)
)) {
  assert.ok(
    !code.includes('@gt/slot:'),
    `server ${file} kept a slot placeholder`
  );
  assert.ok(!code.startsWith('const __gt='), `server ${file} was spliced`);
}
const verifyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-splice-verify-'));
try {
  fs.cpSync(clientDir, verifyDir, { recursive: true });
  fs.cpSync(headersDir, path.join(verifyDir, '_gt-headers'), {
    recursive: true,
  });
  const verified = await verifyBuildOutput({ distDir: verifyDir });
  assert.deepEqual(verified.issues, []);
} finally {
  fs.rmSync(verifyDir, { recursive: true, force: true });
}
console.log(
  `  ${chunkFiles.length} spliced and ${manifest.passthroughChunks.length} passthrough chunks, verified`
);

const { default: startServerEntry } = await import(
  pathToFileURL(path.join(appRoot, 'dist/server/server.js')).href
);
const proxy = createTanStackStartProxy({
  store: createFsAssetStore({ root: clientDir }),
  headersStore: createFsAssetStore({ root: headersDir }),
});
const { server, origin } = await startServer(
  serveApp(proxy.wrapFetch((request) => startServerEntry.fetch(request)))
);

let browser;
try {
  const frChunk =
    chunkFiles.find(
      (file) => relativeImports(first[file.slice(1)]).length > 0
    ) ?? chunkFiles[0];
  const frUrl = `${origin}/_gt/fr/${localeHashes.fr}${frChunk}`;
  const spliced = await fetch(frUrl, { redirect: 'manual' });
  assert.equal(spliced.status, 200);
  assert.equal(spliced.headers.get('cache-control'), IMMUTABLE);
  assert.equal(spliced.headers.get('vary'), null);
  const splicedCode = await spliced.text();
  const [englishHeader, ...englishRest] = first[frChunk.slice(1)].split('\n');
  const [frHeader, ...frRest] = splicedCode.split('\n');
  assert.notEqual(frHeader, englishHeader);
  assert.deepEqual(frRest, englishRest);

  const imports = relativeImports(splicedCode);
  assert.ok(imports.length > 0, `${frChunk} has no relative import`);
  for (const specifier of imports) {
    const response = await fetch(new URL(specifier, frUrl), {
      redirect: 'manual',
    });
    assert.equal(
      response.status,
      200,
      `${specifier} from ${frChunk} answered ${response.status}`
    );
    assert.equal(response.headers.get('cache-control'), IMMUTABLE);
    await response.arrayBuffer();
  }
  console.log(
    `  /_gt/fr/${localeHashes.fr}${frChunk} spliced; ${imports.length} relative imports resolve with 0 redirects`
  );

  const headerFile = manifest.chunks[chunkFiles[0]].locales.fr.headerFile;
  assert.ok(
    fs.existsSync(path.join(serverDir, headerFile)),
    `${headerFile} was not moved to ${headersDir}`
  );
  for (const target of [
    '/_gt-headers/manifest.json',
    '/%5Fgt-headers/manifest.json',
    headerFile,
  ]) {
    const response = await fetch(`${origin}${target}`);
    assert.equal(response.status, 404, `${target} answered ${response.status}`);
  }

  const firstChunkId = manifest.chunks[chunkFiles[0]].id;
  const slotRes = await fetch(`${origin}/_gt/slots/fr/${firstChunkId}.json`);
  assert.equal(slotRes.status, 200);
  const slotJson = await slotRes.json();
  assert.ok(Array.isArray(slotJson));
  const batchRes = await fetch(
    `${origin}/_gt/switch?locale=fr&chunks=${chunkFiles.map((f) => manifest.chunks[f].id).join(',')}`
  );
  assert.equal(batchRes.status, 200);
  const batchJson = await batchRes.json();
  assert.equal(batchJson.locale, 'fr');
  assert.ok(Array.isArray(batchJson.slots[firstChunkId]));

  const frDocument = await fetch(`${origin}/fr/ssr`);
  assert.equal(frDocument.status, 200);
  assert.equal(frDocument.headers.get('vary'), 'Cookie');
  const frHtml = await frDocument.text();
  assert.ok(
    frHtml.includes(`/_gt/fr/${localeHashes.fr}/assets/`),
    '/fr/ssr does not load the fr chunks'
  );
  assert.ok(
    !/["']\/assets\/[^"']+\.js["']/.test(frHtml),
    '/fr/ssr still loads a default-locale chunk'
  );
  assert.ok(
    frHtml.includes('__gtM') && frHtml.includes('__gtLive'),
    '/fr/ssr is missing the live-switch runtime script'
  );
  assert.ok(frHtml.includes('Bonjour depuis le fournisseur racine.'));
  const enHtml = await (await fetch(`${origin}/ssr`)).text();
  assert.ok(
    !/["']\/_gt\/[^"']+\.js["']/.test(enHtml),
    '/ssr loads localized chunks'
  );
  assert.ok(
    enHtml.includes('__gtM') && enHtml.includes('__gtLive'),
    '/ssr is missing the live-switch runtime script'
  );
  assert.ok(enHtml.includes('Hello from the root provider.'));
  const disabled = await fetch(`${origin}/fr/ssr`, {
    headers: { cookie: 'app.i18n=false' },
  });
  assert.equal(disabled.headers.get('cache-control'), 'private, no-store');
  assert.equal(disabled.headers.get('vary'), 'Cookie');
  const disabledHtml = await disabled.text();
  assert.ok(
    !/["']\/_gt\/[^"']+\.js["']/.test(disabledHtml),
    '/fr/ssr with i18n turned off loads localized chunks'
  );
  assert.ok(
    disabledHtml.includes('__gtM'),
    '/fr/ssr with i18n turned off is missing the live-switch runtime script'
  );
  console.log(
    "  SSR documents load their locale's chunks, inject liveSwitch runtime, and vary by the enable-i18n cookie"
  );

  browser = await chromium.launch();
  for (const [pathname, texts, locale] of [
    [
      '/ssr',
      ['Hello from the root provider.', 'A runtime t() string call.'],
      'en',
    ],
    [
      '/fr/ssr',
      [
        'Bonjour depuis le fournisseur racine.',
        'Un appel de chaîne t() au moment de l’exécution.',
      ],
      'fr',
    ],
    [
      '/fr/',
      [
        'Un GTProvider à la racine ; chaque route illustre un comportement de rendu différent de TanStack Start.',
      ],
      'fr',
    ],
  ]) {
    const page = await browser.newPage();
    const errors = [];
    const scripts = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('response', (response) => {
      const url = new URL(response.url());
      if (url.pathname.endsWith('.js')) {
        scripts.push({ path: url.pathname, status: response.status() });
      }
    });
    await page.goto(`${origin}${pathname}`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.readyState === 'complete');
    const body = await page.locator('body').innerText();
    for (const text of texts) {
      assert.ok(body.includes(text), `${pathname} does not show "${text}"`);
    }
    if (pathname === '/ssr') {
      const scriptsBefore = scripts.length;
      const switchRequests = [];
      page.on('request', (req) => {
        const u = new URL(req.url());
        if (u.pathname.startsWith('/_gt/switch')) {
          switchRequests.push(u.pathname + u.search);
        }
      });
      await page.evaluate(() => {
        window.__gtNoReloadSentinel = 'alive';
        return window.__gtLive.s('fr');
      });
      await page
        .getByText('Bonjour depuis le fournisseur racine.')
        .waitFor({ timeout: 10_000 });
      await page
        .getByText('Un appel de chaîne t() au moment de l’exécution.')
        .waitFor({ timeout: 10_000 });
      assert.equal(
        await page.evaluate(() => window.__gtNoReloadSentinel),
        'alive',
        '/ssr reloaded during liveSwitch'
      );
      assert.equal(
        scripts.length,
        scriptsBefore,
        '/ssr re-downloaded JS chunks during liveSwitch'
      );
      assert.ok(
        switchRequests.length >= 1,
        '/ssr did not fetch slots via /_gt/switch'
      );
      const switchCountAfterFr = switchRequests.length;
      await page.evaluate(() => window.__gtLive.s('en'));
      await page
        .getByText('Hello from the root provider.')
        .waitFor({ timeout: 10_000 });
      assert.equal(
        switchRequests.length,
        switchCountAfterFr,
        '/ssr re-fetched cached en slots on return'
      );
    }
    if (pathname === '/fr/') {
      // A client navigation loads the route's lazy chunk relative to the localized entry
      await page.locator('nav a', { hasText: 'SSR' }).click();
      await page.waitForURL(`${origin}/fr/ssr`);
      await page
        .getByText('Bonjour depuis le fournisseur racine.')
        .waitFor({ timeout: 10_000 });
      await page.waitForLoadState('networkidle');
    }
    assert.deepEqual(errors, [], `${pathname} logged errors`);
    assert.ok(scripts.length > 0);
    for (const script of scripts) {
      assert.equal(
        script.status,
        200,
        `${script.path} answered ${script.status}`
      );
      if (locale === 'fr') {
        assert.ok(
          script.path.startsWith(`/_gt/fr/${localeHashes.fr}/`),
          `${pathname} loaded ${script.path}`
        );
      } else {
        assert.ok(
          !script.path.startsWith('/_gt/'),
          `${pathname} loaded ${script.path}`
        );
      }
    }
    console.log(
      `  Chromium ${pathname}: ${scripts.length} scripts, 0 redirects, 0 errors`
    );
    await page.close();
  }
  console.log('tanstack-start splice check passed');
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
