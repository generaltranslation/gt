import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import {
  cpSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  realpathSync,
  readdirSync,
} from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { once } from 'node:events';
import { chromium } from '@playwright/test';

const app = resolve(import.meta.dirname, '../../next-app-router');
const modules = join(app, 'node_modules');
const parent = mkdtempSync(join(app, '.chunks-'));
const cwd = join(parent, 'site');
const next = join(modules, 'next/dist/bin/next');
const json = (file) => JSON.parse(readFileSync(join(cwd, file), 'utf8'));

async function check(origin, browser, locale) {
  const ctx = await browser.newContext();
  await ctx.addCookies([
    { url: origin, name: 'generaltranslation.locale', value: locale },
  ]);
  const page = await ctx.newPage(),
    errors = [],
    requests = [];
  page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => errors.push(e.message));
  const prefix = locale === 'en' ? '' : locale + '_';
  const gate = Promise.withResolvers();
  const failure = Promise.withResolvers();
  let damaged = false;
  await page.route('**/_next/static/gt/*.json', async (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop();
    const values = Object.values(json('.next/static/gt/' + file));
    requests.push(values);
    if (values.includes(prefix + 'Magnolia')) await gate.promise;
    if (!damaged && values.includes(prefix + 'Gardenia')) {
      damaged = true;
      return route.fulfill({ json: {} });
    }
    await route.continue();
  });
  try {
    const response = await page.goto(origin, { waitUntil: 'commit' });
    const html = await response.text();
    assert(html.includes('<strong>' + prefix + 'Magnolia</strong>'));
    assert(
      !html.includes('_Carnation') &&
        !html.includes('_Not found') &&
        !html.includes('_Juniper') &&
        !html.includes('_Gardenia')
    );
    await page.waitForSelector('main[data-ready]');
    if (prefix) {
      await page.waitForSelector('#one');
      assert.equal(await page.locator('[data-hydrated]').count(), 0);
      await page.evaluate(
        () => (window.original = [...document.querySelectorAll('section')])
      );
    }
    gate.resolve();
    await page.waitForSelector('#two[data-hydrated]');
    await page.waitForSelector('#one[data-hydrated]');
    if (prefix)
      assert(
        await page.evaluate(
          () =>
            window.original.length === 2 &&
            window.original.every(
              (node) => document.getElementById(node.id) === node
            )
        )
      );
    for (const [selector, label] of Object.entries({
      h1: 'Lavender',
      small: 'Rosemary',
      '#one strong': 'Magnolia',
      '#one u': 'Peony',
      '#one mark': 'Orchid',
      '#one em': 'Violet red',
      '#two i': 'Bergamot',
      '#two em': 'Violet blue',
      '#two s': 'Poppy',
    })) {
      assert.equal(await page.locator(selector).innerText(), prefix + label);
    }
    assert.equal(requests.length, prefix ? 1 : 0);
    const beforeStartup = requests.length;
    await page.click('#startup');
    await page.getByText(prefix + 'Daffodil', { exact: true }).waitFor();
    assert.equal(requests.length, beforeStartup);
    await page.click('#one button');
    await page
      .locator('#one output')
      .getByText(prefix + 'Primrose', { exact: true })
      .waitFor();
    if (prefix) assert.deepEqual(requests.at(-1), [prefix + 'Primrose']);
    await page.click('#run');
    if (prefix) {
      await page.getByText('retry', { exact: true }).waitFor();
      await page.click('#run');
    }
    await page.getByText(prefix + 'Gardenia', { exact: true }).waitFor();
    await page.click('#computed');
    await page.getByText(prefix + 'Marigold', { exact: true }).waitFor();
    const packCount = requests.length;
    await page.click('#run');
    await page.getByText(prefix + 'Gardenia', { exact: true }).waitFor();
    await page.click('#literal');
    await page.getByText(prefix + 'Marigold', { exact: true }).waitFor();
    assert.equal(requests.length, packCount);
    if (prefix)
      assert.equal(
        requests.filter((values) => values.includes(prefix + 'Magnolia'))
          .length,
        1
      );
    else assert.deepEqual(requests, []);
    await page.click('a[href="/other"]');
    await page.waitForSelector('aside');
    assert.equal(
      await page.locator('footer').innerText(),
      prefix + 'Carnation'
    );
    const other = await ctx.request.get(origin + '/other');
    assert(
      (await other.text()).includes('<footer>' + prefix + 'Carnation</footer>')
    );
    assert.equal(
      await page.locator('aside').innerText(),
      ['Carnation', 'Jasmine', 'Poppy'].map((word) => prefix + word).join(' ')
    );
    assert.equal(
      await page.locator('p').innerText(),
      prefix + 'Juniper ' + prefix + 'Jasmine'
    );
    assert.equal(
      await page.locator('header output').innerText(),
      prefix + 'Daffodil'
    );
    await page.route('**/fail', async (route) => {
      await failure.promise;
      await route.fulfill({ status: 500 });
    });
    await page.getByRole('button', { name: 'fail' }).click();
    await page.getByText(prefix + 'Loading', { exact: true }).waitFor();
    failure.resolve();
    await page
      .getByRole('button', { name: prefix + 'Retry', exact: true })
      .click();
    await page.waitForSelector('aside');
    await page.click('a[href="/plain"]');
    await page.waitForSelector('article');
    assert.equal(await page.locator('article').innerText(), prefix + 'Iris');
    await page.click('a[href="/other/missing"]');
    const fallback = page.getByRole('heading', {
      name: prefix + 'Not found',
      exact: true,
    });
    await fallback.waitFor();
    assert.equal(
      await page.locator('header output').innerText(),
      prefix + 'Daffodil'
    );
    await page.reload();
    await fallback.waitFor();
    assert.equal(requests.length, prefix ? 4 : 0);
    assert.deepEqual(errors, []);
    process.stdout.write(
      'Passed ' + locale + ' (' + requests.length + ' pack requests)\n'
    );
  } finally {
    gate.resolve();
    failure.resolve();
    await ctx.close();
  }
}

try {
  cpSync(join(import.meta.dirname, 'fixture'), cwd, { recursive: true });
  // GT config discovery starts in the launch directory even when Next takes an app argument.
  symlinkSync(
    join(cwd, 'loadTranslations.js'),
    join(parent, 'loadTranslations.js')
  );
  writeFileSync(join(cwd, 'package.json'), '{"private":true}');
  const french = join(cwd, 'translations/fr.json');
  const originalCatalog = readFileSync(french);
  symlinkSync(modules, join(cwd, 'node_modules'), 'dir');
  // The card's nested import must share the root registry across two gt-next installations.
  const duplicate = join(cwd, 'cards/node_modules/gt-next');
  const installed = realpathSync(join(modules, 'gt-next'));
  for (const file of ['package.json', 'dist'])
    cpSync(join(installed, file), join(duplicate, file), { recursive: true });
  symlinkSync(
    join(installed, 'node_modules'),
    join(duplicate, 'node_modules'),
    'dir'
  );
  let root = cwd;
  for (const pkg of [
    'next',
    'gt-next',
    'react',
    'gt-next/node_modules/@generaltranslation/react-core',
  ])
    while (relative(root, realpathSync(join(modules, pkg))).startsWith('..'))
      root = dirname(root);
  const env = {
    ...process.env,
    FIXTURE_ROOT: root,
    NEXT_TELEMETRY_DISABLED: '1',
  };
  const build = () => {
    execFileSync(process.execPath, [next, 'build', '--turbopack'], {
      cwd,
      env,
      stdio: 'inherit',
    });
    const index = json('.next/server/gt-chunks.json');
    assert.deepEqual(Object.keys(index).sort(), ['fr', 'ja']);
    assert.notEqual(index.fr, index.ja);
    return Object.fromEntries(
      Object.entries(index).map(([locale, digest]) => {
        assert.match(digest, /^[A-Za-z0-9_-]{43}$/);
        return [locale, json('.next/server/gt-chunks/' + digest + '.json')];
      })
    );
  };
  const pageSource = join(cwd, 'app/page.jsx');
  const originalPage = readFileSync(pageSource, 'utf8');
  const manifest = build();
  const original = json('.next/server/gt-chunks.json');
  // pnpm's global store can sit outside the workspace inferred from the lockfile.
  delete env.FIXTURE_ROOT;
  env.NEXT_PRIVATE_OUTPUT_TRACE_ROOT = root;
  assert.deepEqual(build(), manifest);
  assert.equal(readFileSync(pageSource, 'utf8'), originalPage);
  const updated = json('translations/fr.json');
  const gardenia = '695eb5242c015c13';
  const helper = Object.keys(manifest.fr.imports).find((site) =>
    Object.hasOwn(
      json('.next/static/gt/' + manifest.fr.imports[site] + '.json'),
      gardenia
    )
  );
  assert(helper);
  delete updated[gardenia];
  writeFileSync(french, JSON.stringify(updated));
  const partial = build();
  assert.deepEqual(partial.ja, manifest.ja);
  assert(!Object.hasOwn(partial.fr.imports, helper));
  assert(Object.hasOwn(partial.ja.imports, helper));
  updated[gardenia] = 'fr_Edited';
  writeFileSync(french, JSON.stringify(updated));
  const rebuilt = build();
  const edited = json('.next/server/gt-chunks.json');
  assert.equal(edited.ja, original.ja);
  assert.notEqual(edited.fr, original.fr);
  const newFiles = Object.values(rebuilt.fr.imports).filter(
    (file) => !Object.values(manifest.fr.imports).includes(file)
  );
  assert.equal(newFiles.length, 1);
  assert.deepEqual(
    Object.values(json('.next/static/gt/' + newFiles[0] + '.json')),
    ['fr_Edited']
  );
  writeFileSync(french, originalCatalog);
  assert.deepEqual(build(), manifest);
  const { tables, imports } = manifest.fr;
  assert.deepEqual(
    new Set(Object.values(tables['app/page'])),
    new Set(['fr_Jasmine', 'fr_Lavender'])
  );
  assert.deepEqual(
    new Set(Object.values(tables['app/other/page'])),
    new Set(['fr_Jasmine', 'fr_Poppy'])
  );
  assert.deepEqual(
    new Set(Object.values(tables['app/other/layout'])),
    new Set(['fr_Loading', 'fr_Retry', 'fr_Carnation', 'fr_Not found'])
  );
  assert.deepEqual(Object.values(tables['app/layout']), ['fr_Iris']);
  assert(!Object.hasOwn(tables, 'app/plain/page'));
  assert.deepEqual(
    new Set(Object.values(tables.HOISTED)),
    new Set([
      'fr_Bergamot',
      'fr_Rosemary',
      'fr_Marigold',
      'fr_Cactus',
      'fr_Lotus',
      'fr_Daffodil',
      'fr_Sunflower',
    ])
  );
  assert(!JSON.stringify(manifest).includes('Juniper'));
  assert.equal(new Set(Object.values(imports)).size, 3);
  for (const file of readdirSync(join(cwd, '.next/static/gt')))
    assert(
      !JSON.stringify(json('.next/static/gt/' + file)).includes('Juniper')
    );
  for (const file of readdirSync(join(cwd, '.next/static/chunks'), {
    recursive: true,
  })) {
    if (!file.endsWith('.js')) continue;
    const code = readFileSync(join(cwd, '.next/static/chunks', file), 'utf8');
    assert.doesNotMatch(code, /GTS1_[a-f0-9]{24}/);
    assert.doesNotMatch(
      code,
      /(?:fr|ja)_(?:Gardenia|Juniper|Carnation|Not found)/
    );
  }
  // A missing unused locale must not break SSR for any active locale.
  const index = json('.next/server/gt-chunks.json');
  index.de = 'missing';
  writeFileSync(
    join(cwd, '.next/server/gt-chunks.json'),
    JSON.stringify(index)
  );
  // Serving a completed build must not depend on a fresh source manifest.
  const header = join(cwd, 'app/Header.jsx');
  const originalHeader = readFileSync(header, 'utf8');
  writeFileSync(header, originalHeader + '\n');
  const server = spawn(
    process.execPath,
    [next, 'start', '-p', '0', '-H', '127.0.0.1', cwd],
    { cwd: parent, env, stdio: ['ignore', 'pipe', 'inherit'] }
  );
  const exited = once(server, 'exit');
  try {
    const base = await new Promise((resolveURL, reject) => {
      server.stdout.on('data', (data) => {
        const url = String(data).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
        if (url) resolveURL(url);
      });
      server.once('exit', () =>
        reject(new Error('Next exited before startup'))
      );
    });
    const browser = await chromium.launch();
    try {
      await Promise.all(
        ['fr', 'ja', 'en'].map((locale) => check(base, browser, locale))
      );
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
    await exited;
    writeFileSync(header, originalHeader);
  }

  writeFileSync(
    join(cwd, 'getLocale.js'),
    "export function getLocale() { return 'fr' }"
  );
  rmSync(join(cwd, '.next'), { recursive: true, force: true });
  execFileSync(process.execPath, [next, 'build', cwd, '--turbopack'], {
    cwd: parent,
    env,
    stdio: 'inherit',
  });
  const html = readFileSync(join(cwd, '.next/server/app/index.html'), 'utf8');
  assert(html.includes('<h1>fr_Lavender</h1>'));
  assert(html.includes('<strong>fr_Magnolia</strong>'));
  const source = join(cwd, 'cards/src/Card.jsx');
  writeFileSync(source, readFileSync(source, 'utf8') + '\n');
  assert.throws(
    () =>
      execFileSync(process.execPath, [next, 'build', '--turbopack'], {
        cwd,
        env,
        stdio: 'pipe',
      }),
    /Stale translation source digest/
  );
} finally {
  rmSync(parent, { recursive: true, force: true });
}
