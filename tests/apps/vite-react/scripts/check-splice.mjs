import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNodeListener } from 'gt-edge/node';
import { chromium } from 'playwright-core';

const appRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);

// Set for every splice build: initializeGTSPA receives it, and must still load no catalog from the GT CDN
const DUMMY_PROJECT_ID = 'gt-test-dummy-project';
// The chunks of the catalogs a spliced build drops, as Vite names them
const CATALOG_CHUNK = /\/(?:fr|zh)-[\w-]+\.js$/;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

function runBuild(outDir, emit, hashStrategy = 'chunk') {
  const result = spawnSync(
    process.execPath,
    [path.join(appRoot, 'node_modules/vite/bin/vite.js'), 'build'],
    {
      cwd: appRoot,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        GT_DELIVERY: 'splice',
        GT_SPLICE_EMIT: emit,
        GT_SPLICE_HASH_STRATEGY: hashStrategy,
        GT_OUT_DIR: outDir,
        GT_PROJECT_ID: DUMMY_PROJECT_ID,
      },
      encoding: 'utf8',
    }
  );
  if (result.status !== 0) {
    throw new Error(
      `Vite build (${emit}, ${hashStrategy} -> ${outDir}) failed:\n${result.stdout}\n${result.stderr}`
    );
  }
}

function listFilesRecursive(rootDir, current = rootDir, files = []) {
  for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
    const fullPath = path.join(current, entry.name);
    if (entry.isDirectory()) {
      listFilesRecursive(rootDir, fullPath, files);
    } else {
      files.push(path.relative(rootDir, fullPath).split(path.sep).join('/'));
    }
  }
  return files.sort();
}

function serveStaticFile(rootDir, req, res) {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  const pathname = url.pathname === '/' ? '/index.html' : url.pathname;
  const resolved = path.resolve(rootDir, `.${pathname}`);
  if (!resolved.startsWith(path.resolve(rootDir) + path.sep)) {
    res.statusCode = 400;
    res.end('Bad Request');
    return;
  }
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    res.statusCode = 404;
    res.end('Not Found');
    return;
  }
  const ext = path.extname(resolved);
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME_TYPES[ext] ?? 'application/octet-stream');
  fs.createReadStream(resolved).pipe(res);
}

async function startServer(listener) {
  const server = http.createServer(listener);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address === 'object');
  return {
    server,
    origin: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      ),
  };
}

const YEAR = String(new Date().getFullYear());
const EXPECTED = {
  en: {
    paragraph: `This paragraph is translated client-side, with a runtime value: ${YEAR}`,
    useGT: 'A string translated with useGT.',
    lazyNote: 'This note loads in its own chunk.',
    lazyPlural: '1 item',
  },
  fr: {
    paragraph: `Ce paragraphe est traduit côté client, avec une valeur au moment de l’exécution\u00a0: ${YEAR}`,
    useGT: 'Une chaîne traduite à l’aide de useGT.',
    lazyNote: 'Cette note se charge dans son propre chunk.',
    lazyPlural: '1 élément',
  },
  zh: {
    paragraph: `此段内容在客户端翻译，并包含一个运行时值：${YEAR}`,
    useGT: '使用 useGT 翻译的文本。',
    lazyNote: '这条说明在它自己的代码块中加载。',
    // zh.json has no translation of the plural, and zh has no `one` category: the source's `one` still renders for 1
    lazyPlural: '1 item',
  },
};

async function verifyPageRender(page, locale) {
  const expected = EXPECTED[locale];
  await page.waitForFunction(
    ([useGT, lazyNote]) =>
      document.body.innerText.includes(useGT) &&
      document.body.innerText.includes(lazyNote),
    [expected.useGT, expected.lazyNote]
  );
  const bodyText = await page.evaluate(() => document.body.innerText);
  assert(
    bodyText.includes(expected.paragraph),
    `Expected ${locale} <T> paragraph in body:\n${bodyText}`
  );
  assert(
    bodyText.includes(expected.useGT),
    `Expected ${locale} t\`\` string in body:\n${bodyText}`
  );
  const lines = bodyText.split('\n').map((line) => line.trim());
  assert(
    lines.includes(expected.lazyPlural),
    `Expected ${locale} lazy plural "${expected.lazyPlural}" on a line of its own in body:\n${bodyText}`
  );
}

/** The requests a page makes, from now on. */
function trackRequests(page) {
  const urls = [];
  page.on('request', (request) => urls.push(request.url()));
  return urls;
}

/**
 * Checks what a page requested in a locale: nothing off its origin (no GT
 * CDN), no catalog chunk and, outside the default locale, no default-locale
 * copy of the lazy chunk, which the locale's import map replaces.
 */
function verifyRequests(urls, { origin, locale, lazyChunk }) {
  const offOrigin = urls.filter((url) => !url.startsWith(`${origin}/`));
  assert.deepEqual(
    offOrigin,
    [],
    `Expected 0 requests to leave ${origin} on ${locale}`
  );
  const catalogs = urls.filter((url) =>
    CATALOG_CHUNK.test(new URL(url).pathname)
  );
  assert.deepEqual(
    catalogs,
    [],
    `Expected 0 catalog chunk requests on ${locale}`
  );
  const lazyPaths = urls
    .map((url) => new URL(url).pathname)
    .filter((pathname) => pathname.endsWith(`/${lazyChunk}`));
  if (locale === 'en') {
    assert.deepEqual(
      lazyPaths,
      [`/${lazyChunk}`],
      'Expected en to load the lazy chunk once'
    );
    return;
  }
  assert.equal(
    lazyPaths.length,
    1,
    `Expected ${locale} to load the lazy chunk once, got ${lazyPaths.join(', ')}`
  );
  assert(
    lazyPaths[0].startsWith(`/_gt/${locale}/`),
    `Expected ${locale} to load its own copy of the lazy chunk, got ${lazyPaths[0]}`
  );
}

/** The lazy chunk of a build, and a check that the project ID reached it. */
function inspectBuild(distDir) {
  const files = listFilesRecursive(distDir);
  const lazyChunks = files.filter((file) =>
    /^assets\/LazyNote-[\w-]+\.js$/.test(file)
  );
  assert.equal(lazyChunks.length, 1, `Expected one lazy chunk in ${distDir}`);
  const code = files
    .filter((file) => file.startsWith('assets/') && file.endsWith('.js'))
    .map((file) => fs.readFileSync(path.join(distDir, file), 'utf8'))
    .join('\n');
  assert(
    code.includes(DUMMY_PROJECT_ID),
    'Expected GT_PROJECT_ID to reach initializeGTSPA in the build'
  );
  assert(
    !files.some((file) => CATALOG_CHUNK.test(`/${file}`)),
    'Expected no catalog chunk in the build'
  );
  return lazyChunks[0];
}

const distA = path.join(appRoot, 'dist-splice-a');
const distB = path.join(appRoot, 'dist-splice-b');
const distStatic = path.join(appRoot, 'dist-splice-static');

for (const dir of [distA, distB, distStatic]) {
  fs.rmSync(dir, { recursive: true, force: true });
}

let browser;
try {
  // 1. Determinism check: two back-to-back runtime builds must be byte-identical
  runBuild('dist-splice-a', 'runtime');
  runBuild('dist-splice-b', 'runtime');

  const filesA = listFilesRecursive(distA);
  const filesB = listFilesRecursive(distB);
  assert.deepEqual(
    filesA,
    filesB,
    'Back-to-back splice builds emitted different file trees'
  );
  for (const file of filesA) {
    const bytesA = fs.readFileSync(path.join(distA, file));
    const bytesB = fs.readFileSync(path.join(distB, file));
    assert(
      bytesA.equals(bytesB),
      `Non-deterministic output detected in ${file}`
    );
  }
  process.stdout.write(
    `PASS: Determinism check (${filesA.length} files byte-for-byte identical)\n`
  );

  // 2. Tree-shaking check: no target-locale catalog text inside default JS assets
  const jsAssets = filesA.filter(
    (f) => f.startsWith('assets/') && f.endsWith('.js')
  );
  assert(jsAssets.length > 0, 'Expected built JS assets');
  for (const file of jsAssets) {
    const code = fs.readFileSync(path.join(distA, file), 'utf8');
    assert(
      !code.includes('Ce paragraphe est traduit'),
      `French catalog text leaked into default chunk ${file}`
    );
    assert(
      !code.includes('此段内容在客户端翻译'),
      `Chinese catalog text leaked into default chunk ${file}`
    );
  }
  process.stdout.write(
    `PASS: Zero target-locale catalog bytes leaked into ${jsAssets.length} JS chunk(s)\n`
  );

  // 3. Runtime splice E2E via gt-edge/node + headless Chromium
  const runtimeLazyChunk = inspectBuild(distA);
  const runtimeServer = await startServer(
    createNodeListener({ root: distA, documents: 'spa' }, (req, res) =>
      serveStaticFile(distA, req, res)
    )
  );

  try {
    // Private headers directory must be blocked with 404
    const manifestRes = await fetch(
      `${runtimeServer.origin}/_gt-headers/manifest.json`
    );
    assert.equal(
      manifestRes.status,
      404,
      'Private /_gt-headers/manifest.json must return 404'
    );

    browser = await chromium.launch();
    const context = await browser.newContext();
    const page = await context.newPage();

    const errors = [];
    const responses = [];
    const requests = trackRequests(page);
    const runtimeRequests = (locale) => ({
      origin: runtimeServer.origin,
      locale,
      lazyChunk: runtimeLazyChunk,
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('response', (res) => {
      responses.push({
        url: res.url(),
        status: res.status(),
        cacheControl: res.headers()['cache-control'] ?? '',
        cdnCacheControl: res.headers()['cdn-cache-control'] ?? '',
      });
    });

    // Visit default locale (en)
    await page.goto(runtimeServer.origin, { waitUntil: 'networkidle' });
    await verifyPageRender(page, 'en');
    assert.equal(
      errors.length,
      0,
      `Console/page errors on en: ${errors.join('; ')}`
    );
    assert.equal(
      responses.filter((r) => r.url.endsWith('.json')).length,
      0,
      'Expected 0 catalog .json requests on initial en load'
    );
    verifyRequests(requests, runtimeRequests('en'));

    // Switch to fr via <LocaleSelector /> (sets generaltranslation.locale=fr and reloads)
    responses.length = 0;
    requests.length = 0;
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle' }),
      page.locator('select').selectOption('fr'),
    ]);
    await verifyPageRender(page, 'fr');
    assert.equal(
      errors.length,
      0,
      `Console/page errors on fr: ${errors.join('; ')}`
    );
    assert.equal(
      responses.filter((r) => r.url.endsWith('.json')).length,
      0,
      'Expected 0 catalog .json requests on fr load'
    );
    verifyRequests(requests, runtimeRequests('fr'));
    const frSplicedChunks = responses.filter((r) => r.url.includes('/_gt/fr/'));
    assert(
      frSplicedChunks.length > 0,
      'Expected at least one /_gt/fr/ spliced chunk'
    );
    for (const chunk of frSplicedChunks) {
      assert.equal(chunk.status, 200);
      assert.equal(chunk.cacheControl, 'public, max-age=31536000, immutable');
      assert.equal(
        chunk.cdnCacheControl,
        'public, max-age=31536000, immutable'
      );
    }

    // Switch to zh via <LocaleSelector />
    responses.length = 0;
    requests.length = 0;
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle' }),
      page.locator('select').selectOption('zh'),
    ]);
    await verifyPageRender(page, 'zh');
    assert.equal(
      errors.length,
      0,
      `Console/page errors on zh: ${errors.join('; ')}`
    );
    assert.equal(
      responses.filter((r) => r.url.endsWith('.json')).length,
      0,
      'Expected 0 catalog .json requests on zh load'
    );
    verifyRequests(requests, runtimeRequests('zh'));
    const zhSplicedChunks = responses.filter((r) => r.url.includes('/_gt/zh/'));
    assert(
      zhSplicedChunks.length > 0,
      'Expected at least one /_gt/zh/ spliced chunk'
    );

    await context.close();
    process.stdout.write(
      'PASS: Runtime splice E2E (en -> fr -> zh via LocaleSelector, lazy chunk, 0 catalog or CDN fetches with GT_PROJECT_ID, no default-locale lazy chunk in fr/zh, immutable headers, 404 private headers)\n'
    );
  } finally {
    await runtimeServer.close();
  }

  // 4. Static emit E2E via dumb static file server (zero gt-edge runtime!) + headless Chromium.
  // hashStrategy 'locale' leaves a lazy chunk's own path out of the import map, where a module preload would fetch its default-locale copy
  runBuild('dist-splice-static', 'static', 'locale');
  assert(
    !fs.existsSync(path.join(distStatic, '_gt-headers')),
    'Static emit must delete _gt-headers/'
  );
  assert(
    fs.existsSync(path.join(distStatic, '_headers')),
    'Static emit must write _headers'
  );

  const staticLazyChunk = inspectBuild(distStatic);
  const staticServer = await startServer((req, res) =>
    serveStaticFile(distStatic, req, res)
  );
  try {
    // Fresh cookie-less visits to each static document initialize their baked locale automatically
    for (const [locale, docPath] of [
      ['en', '/index.html'],
      ['fr', '/fr/index.html'],
      ['zh', '/zh/index.html'],
    ]) {
      const context = await browser.newContext();
      const page = await context.newPage();
      const errors = [];
      const jsonRequests = [];
      const requests = trackRequests(page);
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
      });
      page.on('pageerror', (err) => errors.push(err.message));
      page.on('response', (res) => {
        if (res.url().endsWith('.json')) jsonRequests.push(res.url());
      });

      await page.goto(`${staticServer.origin}${docPath}`, {
        waitUntil: 'networkidle',
      });
      await verifyPageRender(page, locale);
      assert.equal(
        errors.length,
        0,
        `Console/page errors on static ${locale}: ${errors.join('; ')}`
      );
      assert.equal(
        jsonRequests.length,
        0,
        `Expected 0 .json requests on static ${locale}`
      );
      verifyRequests(requests, {
        origin: staticServer.origin,
        locale,
        lazyChunk: staticLazyChunk,
      });

      // Verify switching via <LocaleSelector /> navigates to the matching static document
      if (locale === 'fr') {
        await Promise.all([
          page.waitForNavigation({ waitUntil: 'networkidle' }),
          page.locator('select').selectOption('zh'),
        ]);
        assert(
          page.url().endsWith('/zh/index.html'),
          `Expected static locale switch fr -> zh to navigate to /zh/index.html, got ${page.url()}`
        );
        await verifyPageRender(page, 'zh');
      }
      await context.close();
    }
    process.stdout.write(
      'PASS: Static emit E2E (hashStrategy locale; fresh en/fr/zh visits + LocaleSelector navigation on dumb static server, lazy chunk, 0 runtime proxy, 0 catalog or CDN fetches, no default-locale lazy chunk in fr/zh)\n'
    );
  } finally {
    await staticServer.close();
  }
} finally {
  if (browser) await browser.close();
  for (const dir of [distA, distB, distStatic]) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
