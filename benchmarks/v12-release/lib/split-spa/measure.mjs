import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http2 from 'node:http2';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { addBytes } from '../stats.mjs';

export const network = {
  latency: 150,
  downloadThroughput: 1_600_000 / 8,
  uploadThroughput: 750_000 / 8,
};

export function credentials() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'split-spa-'));
  try {
    const cert = execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        'key.pem',
        '-days',
        '1',
        '-subj',
        '/CN=localhost',
      ],
      { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] }
    );
    return { cert, key: fs.readFileSync(path.join(dir, 'key.pem')) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const types = {
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.html': 'text/html',
};

export function assetKind(file, catalogs) {
  if (file === 'index.html') return 'html';
  if (file.endsWith('.json') || catalogs.has(file)) return 'translations';
  assert(file.endsWith('.js'), 'Unexpected asset ' + file);
  return 'js';
}

function assetMap(dist) {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(dist, '.vite/manifest.json'), 'utf8')
  );
  const catalogs = new Set(
    Object.values(manifest)
      .filter((e) => e.src === 'src/_gt/fr.json')
      .map((e) => e.file)
  );
  const assets = new Map();
  for (const file of fs.readdirSync(dist, { recursive: true })) {
    const name = file.split(path.sep).join('/');
    if (name !== 'index.html' && !name.startsWith('assets/')) continue;
    const ext = path.extname(name);
    if (!Object.hasOwn(types, ext)) continue;
    const raw = fs.readFileSync(path.join(dist, file));
    const body = zlib.brotliCompressSync(raw, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
      },
    });
    assets.set('/' + name, {
      body,
      type: types[ext],
      kind: assetKind(name, catalogs),
      sizes: {
        raw: raw.length,
        gzip: zlib.gzipSync(raw, { level: 9 }).length,
        brotli: body.length,
      },
    });
  }
  return assets;
}

export async function serve(dist, tls) {
  const assets = assetMap(dist);
  assert(assets.has('/index.html'), 'Missing SPA entry document');
  assets.set('/r1', assets.get('/index.html'));
  const server = http2.createSecureServer(tls, (req, res) => {
    const asset = assets.get(req.url.split('?')[0]);
    if (!asset) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, {
      'content-type': asset.type + '; charset=utf-8',
      'content-encoding': 'br',
      'content-length': asset.body.length,
      'cache-control': 'no-store',
    });
    res.end(asset.body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    origin: 'https://127.0.0.1:' + server.address().port,
    assets,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

export function verifyDelivery(key, files, assets) {
  const translations = files.filter((file) => file.kind === 'translations');
  if (key === 'stable' || key === 'v12') {
    assert.equal(translations.length, 1, 'Expected a single catalog');
    assert(
      translations[0].path.endsWith('.js'),
      'Expected the Vite catalog module'
    );
    return;
  }
  assert(
    translations.every((file) => file.path.endsWith('.json')),
    'Expected split JSON assets'
  );
  const route = translations.find((file) =>
    file.path.split('/').at(-1).startsWith('r1-')
  );
  assert(route, 'Missing translation file for r1');
  const content = JSON.parse(
    zlib.brotliDecompressSync(assets.get(route.path).body)
  );
  assert.equal(
    Array.isArray(content),
    key === 'minified',
    'Unexpected hash minification'
  );
}

export function totals(files) {
  const sum = {
    requests: files.length,
    total: { raw: 0, gzip: 0, brotli: 0 },
    translations: { raw: 0, gzip: 0, brotli: 0 },
    js: { raw: 0, gzip: 0, brotli: 0 },
    html: { raw: 0, gzip: 0, brotli: 0 },
  };
  for (const { kind, sizes } of files) {
    sum[kind] = addBytes(sum[kind], sizes);
    sum.total = addBytes(sum.total, sizes);
  }
  return sum;
}

function observe(expected) {
  const matches = () =>
    Object.entries(expected).every(
      ([selector, text]) =>
        document.querySelector(selector)?.textContent === text
    );
  const observer = new window.MutationObserver(() => {
    if (!matches()) return;
    observer.disconnect();
    window.requestAnimationFrame(() => {
      window.firstTranslatedFrame = performance.now();
    });
  });
  observer.observe(document, {
    subtree: true,
    childList: true,
    characterData: true,
  });
}

export async function visit(browser, server, locale, expected, slow) {
  const context = await browser.newContext({
    locale,
    serviceWorkers: 'block',
    ignoreHTTPSErrors: true,
  });
  try {
    await context.addCookies([
      { name: 'generaltranslation.locale', value: locale, url: server.origin },
    ]);
    const page = await context.newPage();
    const errors = [];
    const responses = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('requestfailed', (r) => errors.push(r.url()));
    page.on('console', (m) => {
      if (['error', 'warning'].includes(m.type())) errors.push(m.text());
    });
    page.on('response', (r) => responses.push(r));
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    if (slow)
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        ...network,
      });
    await page.addInitScript(observe, expected);
    await page.goto(server.origin + '/r1', { waitUntil: 'commit' });
    await page.waitForFunction(
      () => window.firstTranslatedFrame !== undefined,
      null,
      { timeout: 60000 }
    );
    if (!slow) await page.waitForLoadState('networkidle');
    const result = await page.evaluate(
      (selectors) => ({
        time: window.firstTranslatedFrame,
        text: Object.fromEntries(
          selectors.map((s) => [s, document.querySelector(s)?.textContent])
        ),
      }),
      Object.keys(expected)
    );
    assert.deepEqual(result.text, expected);
    const files = responses.map((r) => {
      const url = new URL(r.url());
      assert.equal(url.origin, server.origin);
      assert.equal(r.status(), 200, r.url());
      assert.equal(r.headers()['content-encoding'], 'br');
      const asset = server.assets.get(url.pathname);
      return { path: url.pathname, kind: asset.kind, sizes: asset.sizes };
    });
    assert.deepEqual(errors, []);
    const sums = totals(files);
    assert.equal(
      sums.translations.raw > 0,
      locale === 'fr',
      'Unexpected locale payload'
    );
    return { time: result.time, files, ...sums };
  } finally {
    await context.close();
  }
}
