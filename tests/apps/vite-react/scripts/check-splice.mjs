import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGTEdgeHandler, manifestFromStore } from 'gt-edge';
import { createNodeHandler } from 'gt-edge/node';
import { createFsAssetStore } from 'gt-edge/vite';
import { chromium } from 'playwright-core';

const appRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);

const DUMMY_PROJECT_ID = 'gt-test-dummy-project';
const CATALOG_CHUNK = /\/(?:fr|zh)-[\w-]+\.js$/;
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

function runBuild(outDir) {
  const result = spawnSync(
    process.execPath,
    [path.join(appRoot, 'node_modules/vite/bin/vite.js'), 'build'],
    {
      cwd: appRoot,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        GT_DELIVERY: 'splice',
        GT_OUT_DIR: outDir,
        GT_PROJECT_ID: DUMMY_PROJECT_ID,
      },
      encoding: 'utf8',
    }
  );
  if (result.status !== 0) {
    throw new Error(
      `Vite splice build (${outDir}) failed:\n${result.stdout}\n${result.stderr}`
    );
  }
}

function listFilesRecursive(rootDir, current = rootDir, files = []) {
  for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
    const fullPath = path.join(current, entry.name);
    if (entry.isDirectory()) listFilesRecursive(rootDir, fullPath, files);
    else files.push(path.relative(rootDir, fullPath).split(path.sep).join('/'));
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
  res.statusCode = 200;
  res.setHeader(
    'Content-Type',
    MIME_TYPES[path.extname(resolved)] ?? 'application/octet-stream'
  );
  fs.createReadStream(resolved).pipe(res);
}

async function startEdgeServer(distDir) {
  const store = createFsAssetStore(distDir);
  const manifest = await manifestFromStore(store);
  const edgeMiddleware = createNodeHandler(
    createGTEdgeHandler({ manifest, store })
  );
  const server = http.createServer(async (req, res) => {
    const handled = await edgeMiddleware(req, res);
    if (!handled) serveStaticFile(distDir, req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address === 'object');
  return {
    manifest,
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
      `Expected ${locale} lazy plural "${expected.lazyPlural}" in body:\n${bodyText}`
    );
  }
}

const distA = path.join(appRoot, 'dist-splice-a');
const distB = path.join(appRoot, 'dist-splice-b');
for (const dir of [distA, distB])
  fs.rmSync(dir, { recursive: true, force: true });

let browser;
try {
  // 1. Determinism check
  runBuild('dist-splice-a');
  runBuild('dist-splice-b');
  const filesA = listFilesRecursive(distA);
  const filesB = listFilesRecursive(distB);
  assert.deepEqual(
    filesA,
    filesB,
    'Back-to-back splice builds emitted different files'
  );
  for (const file of filesA) {
    assert(
      fs
        .readFileSync(path.join(distA, file))
        .equals(fs.readFileSync(path.join(distB, file))),
      `Non-deterministic output in ${file}`
    );
  }
  process.stdout.write(
    `PASS: Determinism (${filesA.length} byte-identical files)\n`
  );

  // 2. Zero target-locale bytes in default chunks & no catalog chunks
  const jsAssets = filesA.filter(
    (f) => f.startsWith('assets/') && f.endsWith('.js')
  );
  const lazyChunks = jsAssets.filter((f) =>
    /^assets\/LazyNote-[\w-]+\.js$/.test(f)
  );
  assert.equal(lazyChunks.length, 1, 'Expected one LazyNote chunk');
  assert(
    !filesA.some((f) => CATALOG_CHUNK.test(`/${f}`)),
    'Expected 0 catalog chunks'
  );
  for (const file of jsAssets) {
    const code = fs.readFileSync(path.join(distA, file), 'utf8');
    assert(
      !code.includes('Ce paragraphe est traduit'),
      `French leaked into ${file}`
    );
    assert(
      !code.includes('此段内容在客户端翻译'),
      `Chinese leaked into ${file}`
    );
  }
  process.stdout.write(
    `PASS: Zero target-locale bytes in ${jsAssets.length} default JS chunk(s)\n`
  );

  // 3. Full gt-edge + Chromium E2E
  const server = await startEdgeServer(distA);
  try {
    // Private headers blocked with 404
    const privRes = await fetch(`${server.origin}/_gt/headers/manifest.json`);
    assert.equal(
      privRes.status,
      404,
      'Private /_gt/headers/manifest.json must return 404'
    );

    browser = await chromium.launch();
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    const requests = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => requests.push(r.url()));

    // Fresh en load
    await page.goto(server.origin, { waitUntil: 'networkidle' });
    await verifyPageRender(page, 'en');
    assert.deepEqual(
      requests.filter((u) => !u.startsWith(`${server.origin}/`)),
      [],
      'Expected 0 off-origin requests'
    );

    // Zero-reload live switches: en -> fr -> zh -> en
    await page.evaluate(() => {
      window.__gtSentinel = 'alive';
    });
    requests.length = 0;
    const switchResponses = [];
    page.on('response', (res) => {
      if (res.url().includes('/_gt/switch')) switchResponses.push(res);
    });
    await page.locator('select').selectOption('fr');
    await verifyPageRender(page, 'fr');
    assert.equal(await page.evaluate(() => window.__gtSentinel), 'alive');
    assert(
      requests.some((u) => u.includes('/_gt/switch?locale=fr')),
      'Expected /_gt/switch request for fr'
    );
    assert.equal(
      switchResponses.at(-1)?.headers()['cache-control'],
      'public, no-cache',
      'Expected /_gt/switch Cache-Control: public, no-cache'
    );

    requests.length = 0;
    await page.locator('select').selectOption('zh');
    await verifyPageRender(page, 'zh');
    assert.equal(await page.evaluate(() => window.__gtSentinel), 'alive');
    assert(
      requests.some((u) => u.includes('/_gt/switch?locale=zh')),
      'Expected /_gt/switch request for zh'
    );

    // Switch back to en from cache (0 /_gt/switch requests)
    requests.length = 0;
    await page.locator('select').selectOption('en');
    await verifyPageRender(page, 'en');
    assert.equal(await page.evaluate(() => window.__gtSentinel), 'alive');
    assert.equal(
      requests.filter((u) => u.includes('/_gt/switch')).length,
      0,
      'Expected 0 /_gt/switch requests when switching back to cached en'
    );

    // Fresh fr & zh document loads via cookie
    for (const locale of ['fr', 'zh']) {
      const freshCtx = await browser.newContext();
      await freshCtx.addCookies([
        { name: server.manifest.cookieName, value: locale, url: server.origin },
      ]);
      const freshPage = await freshCtx.newPage();
      const freshReqs = [];
      freshPage.on('request', (r) => freshReqs.push(r.url()));
      await freshPage.goto(server.origin, { waitUntil: 'networkidle' });
      assert.equal(
        await freshPage.evaluate(() => document.documentElement.lang),
        locale,
        `Expected fresh ${locale} load to have <html lang="${locale}">`
      );
      await verifyPageRender(freshPage, locale);
      assert(
        freshReqs.some(
          (u) =>
            u.includes(`/_gt/${locale}/`) && u.endsWith(`/${lazyChunks[0]}`)
        ),
        `Expected fresh ${locale} load to fetch localized lazy chunk via importmap`
      );
      await freshCtx.close();
    }

    // Post-switch lazy chunk loading (?deferLazy)
    const lazyCtx = await browser.newContext();
    const lazyPage = await lazyCtx.newPage();
    await lazyPage.goto(`${server.origin}/?deferLazy=1`, {
      waitUntil: 'networkidle',
    });
    await verifyPageRender(lazyPage, 'en', { expectLazy: false });
    await lazyPage.evaluate(() => {
      window.__gtSentinel = 'alive';
    });
    await lazyPage.locator('select').selectOption('fr');
    await verifyPageRender(lazyPage, 'fr', { expectLazy: false });
    await lazyPage.getByTestId('load-lazy').click();
    await verifyPageRender(lazyPage, 'fr', { expectLazy: true });
    assert.equal(await lazyPage.evaluate(() => window.__gtSentinel), 'alive');
    await lazyCtx.close();

    assert.equal(
      errors.length,
      0,
      `Unexpected browser errors: ${errors.join('; ')}`
    );
    process.stdout.write('PASS: Full gt-edge + Chromium splice E2E passed\n');
  } finally {
    await server.close();
  }
} finally {
  await browser?.close();
  for (const dir of [distA, distB])
    fs.rmSync(dir, { recursive: true, force: true });
}
