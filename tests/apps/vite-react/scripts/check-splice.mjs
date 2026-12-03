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

function runBuild(outDir, emit, hashStrategy = 'chunk', liveSwitch = true) {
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
        ...(liveSwitch === false ? { GT_SPLICE_LIVE_SWITCH: 'false' } : {}),
        GT_OUT_DIR: outDir,
        GT_PROJECT_ID: DUMMY_PROJECT_ID,
      },
      encoding: 'utf8',
    }
  );
  if (result.status !== 0) {
    throw new Error(
      `Vite build (${emit}, ${hashStrategy}, liveSwitch=${liveSwitch} -> ${outDir}) failed:\n${result.stdout}\n${result.stderr}`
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

async function verifyPageRender(page, locale, { expectLazy = true } = {}) {
  const expected = EXPECTED[locale];
  await page.waitForFunction(
    ([useGT, lazyNote, checkLazy]) =>
      document.body.innerText.includes(useGT) &&
      (!checkLazy || document.body.innerText.includes(lazyNote)),
    [expected.useGT, expected.lazyNote, expectLazy]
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
  if (expectLazy) {
    const lines = bodyText.split('\n').map((line) => line.trim());
    assert(
      lines.includes(expected.lazyPlural),
      `Expected ${locale} lazy plural "${expected.lazyPlural}" on a line of its own in body:\n${bodyText}`
    );
  }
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
const distReload = path.join(appRoot, 'dist-splice-reload');
const distStaticReload = path.join(appRoot, 'dist-splice-static-reload');

for (const dir of [distA, distB, distStatic, distReload, distStaticReload]) {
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

    // Plant sentinel to prove live switch performs ZERO page reloads
    await page.evaluate(() => {
      window.__gtSentinel = 'alive';
    });

    // Live-switch en -> fr via <LocaleSelector /> (no page reload, no chunk re-download)
    responses.length = 0;
    requests.length = 0;
    await page.locator('select').selectOption('fr');
    await verifyPageRender(page, 'fr');
    assert.equal(
      await page.evaluate(() => window.__gtSentinel),
      'alive',
      'Expected en -> fr live switch without page reload'
    );
    assert.equal(
      errors.length,
      0,
      `Console/page errors on live switch fr: ${errors.join('; ')}`
    );
    assert(
      responses.some((r) => r.url.includes('/_gt/switch?locale=fr')),
      'Expected /_gt/switch request on en -> fr live switch'
    );
    assert.deepEqual(
      requests.filter((u) => new URL(u).pathname.endsWith('.js')),
      [],
      'Expected 0 JS chunk re-downloads on live switch en -> fr'
    );

    // Live-switch fr -> zh via <LocaleSelector />
    responses.length = 0;
    requests.length = 0;
    await page.locator('select').selectOption('zh');
    await verifyPageRender(page, 'zh');
    assert.equal(
      await page.evaluate(() => window.__gtSentinel),
      'alive',
      'Expected fr -> zh live switch without page reload'
    );
    assert(
      responses.some((r) => r.url.includes('/_gt/switch?locale=zh')),
      'Expected /_gt/switch request on fr -> zh live switch'
    );
    assert.deepEqual(
      requests.filter((u) => new URL(u).pathname.endsWith('.js')),
      [],
      'Expected 0 JS chunk re-downloads on live switch fr -> zh'
    );

    // Live-switch zh -> en (already cached from initial load: 0 network requests!)
    responses.length = 0;
    requests.length = 0;
    await page.locator('select').selectOption('en');
    await verifyPageRender(page, 'en');
    assert.equal(
      await page.evaluate(() => window.__gtSentinel),
      'alive',
      'Expected zh -> en live switch without page reload'
    );
    assert.deepEqual(
      requests,
      [],
      `Expected 0 network requests on cached zh -> en live switch, got ${requests.join(', ')}`
    );

    // Post-switch lazy chunk load: switch en -> fr first, then load LazyNote -> zero flash of English!
    const deferredPage = await context.newPage();
    deferredPage.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    deferredPage.on('pageerror', (err) => errors.push(err.message));
    await deferredPage.goto(`${runtimeServer.origin}/?deferLazy=1`, {
      waitUntil: 'networkidle',
    });
    await verifyPageRender(deferredPage, 'en', { expectLazy: false });
    await deferredPage.locator('select').selectOption('fr');
    await verifyPageRender(deferredPage, 'fr', { expectLazy: false });
    await deferredPage.evaluate((englishLazy) => {
      window.__gtSawEnglishLazy = false;
      new window.MutationObserver(() => {
        if (document.body.innerText.includes(englishLazy)) {
          window.__gtSawEnglishLazy = true;
        }
      }).observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }, EXPECTED.en.lazyNote);
    await deferredPage.locator('[data-testid="load-lazy"]').click();
    await verifyPageRender(deferredPage, 'fr', { expectLazy: true });
    assert.equal(
      await deferredPage.evaluate(() => window.__gtSawEnglishLazy),
      false,
      'Expected post-switch lazy chunk to render in fr with zero flash of en'
    );
    await deferredPage.close();

    // Fresh visit with fr cookie still serves immutable /_gt/fr/ spliced chunks directly
    const frContext = await browser.newContext();
    await frContext.addCookies([
      {
        name: 'generaltranslation.locale',
        value: 'fr',
        url: runtimeServer.origin,
      },
    ]);
    const frPage = await frContext.newPage();
    const frResponses = [];
    const frRequests = trackRequests(frPage);
    frPage.on('response', (res) => {
      frResponses.push({
        url: res.url(),
        status: res.status(),
        cacheControl: res.headers()['cache-control'] ?? '',
        cdnCacheControl: res.headers()['cdn-cache-control'] ?? '',
      });
    });
    await frPage.goto(runtimeServer.origin, { waitUntil: 'networkidle' });
    await verifyPageRender(frPage, 'fr');
    verifyRequests(frRequests, runtimeRequests('fr'));
    const frSplicedChunks = frResponses.filter((r) =>
      r.url.includes('/_gt/fr/')
    );
    assert(
      frSplicedChunks.length > 0,
      'Expected at least one /_gt/fr/ spliced chunk on initial fr visit'
    );
    for (const chunk of frSplicedChunks) {
      assert.equal(chunk.status, 200);
      assert.equal(chunk.cacheControl, 'public, max-age=31536000, immutable');
      assert.equal(
        chunk.cdnCacheControl,
        'public, max-age=31536000, immutable'
      );
    }
    await frContext.close();

    await context.close();
    process.stdout.write(
      'PASS: Runtime splice liveSwitch E2E (en -> fr -> zh -> en zero reload & zero chunk re-download, /_gt/switch, cached en return, post-switch lazy chunk zero flash, fresh fr immutable chunks, 404 private headers)\n'
    );
  } finally {
    await runtimeServer.close();
  }

  // 4. Static emit E2E with liveSwitch (default) via dumb static file server + headless Chromium.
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
  assert(
    listFilesRecursive(distStatic).some((f) => f.startsWith('_gt/slots/')),
    'Static emit with liveSwitch must materialize _gt/slots/<locale>/<id>.json'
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
        `Expected 0 .json requests on initial static ${locale}`
      );
      verifyRequests(requests, {
        origin: staticServer.origin,
        locale,
        lazyChunk: staticLazyChunk,
      });

      // Live-switch fr -> zh -> fr on dumb static server using /_gt/slots/ with ZERO page reload!
      if (locale === 'fr') {
        await page.evaluate(() => {
          window.__gtSentinel = 'static-alive';
        });
        requests.length = 0;
        jsonRequests.length = 0;
        await page.locator('select').selectOption('zh');
        await verifyPageRender(page, 'zh');
        assert.equal(
          await page.evaluate(() => window.__gtSentinel),
          'static-alive',
          'Expected static fr -> zh live switch without page reload'
        );
        assert(
          jsonRequests.length > 0 &&
            jsonRequests.every((u) => u.includes('/_gt/slots/zh/')),
          `Expected static live switch to fetch /_gt/slots/zh/*.json, got ${jsonRequests.join(', ')}`
        );
        assert.deepEqual(
          requests.filter((u) => new URL(u).pathname.endsWith('.js')),
          [],
          'Expected 0 JS chunk re-downloads on static live switch'
        );

        // Return zh -> fr: cached from initial fr document, 0 requests!
        requests.length = 0;
        await page.locator('select').selectOption('fr');
        await verifyPageRender(page, 'fr');
        assert.deepEqual(
          requests,
          [],
          `Expected 0 requests returning to cached fr on static site, got ${requests.join(', ')}`
        );
      }
      await context.close();
    }

    // Post-switch deferred lazy chunk on dumb static server -> fetches /_gt/slots/fr/<id>.json in parallel, zero flash
    const staticDeferredContext = await browser.newContext();
    const staticDeferredPage = await staticDeferredContext.newPage();
    await staticDeferredPage.goto(
      `${staticServer.origin}/index.html?deferLazy=1`,
      { waitUntil: 'networkidle' }
    );
    await verifyPageRender(staticDeferredPage, 'en', { expectLazy: false });
    await staticDeferredPage.locator('select').selectOption('fr');
    await verifyPageRender(staticDeferredPage, 'fr', { expectLazy: false });
    await staticDeferredPage.evaluate((englishLazy) => {
      window.__gtSawEnglishLazy = false;
      new window.MutationObserver(() => {
        if (document.body.innerText.includes(englishLazy)) {
          window.__gtSawEnglishLazy = true;
        }
      }).observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }, EXPECTED.en.lazyNote);
    await staticDeferredPage.locator('[data-testid="load-lazy"]').click();
    await verifyPageRender(staticDeferredPage, 'fr', { expectLazy: true });
    assert.equal(
      await staticDeferredPage.evaluate(() => window.__gtSawEnglishLazy),
      false,
      'Expected static post-switch lazy chunk to render in fr with zero flash'
    );
    await staticDeferredContext.close();

    process.stdout.write(
      'PASS: Static emit liveSwitch E2E (hashStrategy locale; fresh en/fr/zh visits + zero-reload /_gt/slots/ live switch + cached return + post-switch lazy chunk zero flash)\n'
    );
  } finally {
    await staticServer.close();
  }

  // 5. Opt-out liveSwitch: false E2E (reload-on-switch for runtime & static)
  runBuild('dist-splice-reload', 'runtime', 'chunk', false);
  const reloadServer = await startServer(
    createNodeListener({ root: distReload, documents: 'spa' }, (req, res) =>
      serveStaticFile(distReload, req, res)
    )
  );
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(reloadServer.origin, { waitUntil: 'networkidle' });
    await verifyPageRender(page, 'en');
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle' }),
      page.locator('select').selectOption('fr'),
    ]);
    await verifyPageRender(page, 'fr');
    await context.close();
  } finally {
    await reloadServer.close();
  }

  runBuild('dist-splice-static-reload', 'static', 'locale', false);
  const staticReloadServer = await startServer((req, res) =>
    serveStaticFile(distStaticReload, req, res)
  );
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${staticReloadServer.origin}/fr/index.html`, {
      waitUntil: 'networkidle',
    });
    await verifyPageRender(page, 'fr');
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle' }),
      page.locator('select').selectOption('zh'),
    ]);
    assert(
      page.url().endsWith('/zh/index.html'),
      `Expected liveSwitch:false static switch fr -> zh to navigate to /zh/index.html, got ${page.url()}`
    );
    await verifyPageRender(page, 'zh');
    await context.close();
    process.stdout.write(
      'PASS: liveSwitch: false opt-out E2E (runtime reload + static document navigation)\n'
    );
  } finally {
    await staticReloadServer.close();
  }
} finally {
  if (browser) await browser.close();
  for (const dir of [distA, distB, distStatic, distReload, distStaticReload]) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
