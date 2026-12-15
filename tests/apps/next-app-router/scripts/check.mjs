import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = join(root, '.next');
// Copied into the app for one build: its force-static page keeps its routes' pages
// from placing, and no other.
const staticRoute = join(root, 'app/slot');
const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
const catalog = JSON.parse(
  readFileSync(join(root, 'public/_gt/fr.json'), 'utf8')
);
const SERVER_T = '3a426e18bfa643bd';
const CLIENT_T = '99a780efcbb529ab';
const ORDERS_SERVER_T = '6862956fa8dc0a94';
const ORDERS_CLIENT_T = '229506742cacee12';
const SHARED_T = '07f79b1e4ceebb32';
// A client <T> of the layout of /orders.
const ORDERS_LAYOUT_T = '7e80559c41c7a4bf';
// Hashed in a client component of /, and read at runtime by a msg() that only
// the browser build of a client component of /orders holds.
const USE_GT = 'dcec2ca4a53c4f6c';
const ORDERS_USE_GT = '93b72f7a2f8eaa28';
const ORDERS_SAVE = '3638c6269a914b05';
// Built by a callback in the same file as the useGT() whose t it is passed.
const ORDERS_PACKED = '979b1a54c88b455f';
const SHARED_USE_GT = '1b4b6064dabee028';
const ORDERS_SERVER_USE_GT = '3605bcd087c0fb6c';
// Hashed in the orders page, and built at runtime by a t passed to a client
// component of / in another file.
const SHIPPED = 'b960bc8c3cab98b4';
// Hashed in the orders page, and read at runtime by a derive() template and
// by m(msg()) in a client component of /.
const DELIVERED = '42f08c4b63450b6f';
const RETURNED = 'c219a571e0c790f1';
const GET_GT = '00c1c482fe12d84c';
// A client <T> of a parallel route beside the force-static page of static-route/.
const PANEL_T = 'c673c3355f145c38';
// What /slot renders: Next.js prerenders it without a request, so in the
// default locale.
const STATIC_PAGE_TEXT = 'A page Next.js renders statically';
const PANEL_TEXT =
  'This paragraph is translated in a parallel route beside a static page.';
// Text no French payload may hold: a payload carries one locale.
const chineseTexts = Object.values(
  JSON.parse(readFileSync(join(root, 'public/_gt/zh.json'), 'utf8'))
).map((entry) => (typeof entry === 'string' ? entry : [entry.c].flat()[0]));
const SERVER_TEXT = 'Ce paragraphe est traduit dans un composant serveur React';
const READY_MS = 30_000;
// What next@16.2.9 sends when a <Link> on / navigates to /orders: the root
// layout stays, so only the segments below it are rendered.
const NAVIGATION_FROM_HOME = {
  RSC: '1',
  'Next-Router-State-Tree': encodeURIComponent(
    JSON.stringify([
      '',
      {
        children: [
          'orders',
          { children: ['__PAGE__', {}, null, null, 0] },
          null,
          'refetch',
          0,
        ],
      },
      null,
      null,
      16,
    ])
  ),
  'Next-Url': '/',
};

function build(bundler, split) {
  const env = {
    ...process.env,
    CHECK_COMPILER: 'swc',
    CHECK_SPLIT: String(split),
  };
  rmSync(distDir, { recursive: true, force: true });
  const { error, status, stdout, stderr } = spawnSync(
    process.execPath,
    [next, 'build', ...(bundler === 'webpack' ? ['--webpack'] : [])],
    { cwd: root, encoding: 'utf8', env }
  );
  if (error) throw error;
  if (stderr) process.stderr.write(stderr);
  if (status !== 0) throw new Error(`Next.js build failed\n${stdout}`);
  if (split === 'segments') {
    const warnings = (stdout + '\n' + stderr)
      .split('\n')
      .filter((line) => line.includes('inherits translations'));
    check(
      'only the wrapped route emits a file-specific build warning',
      warnings.length === 1 &&
        warnings[0].includes('app/orders/wrapped/page.segments.tsx'),
      warnings.join('\n')
    );
  }
  return env;
}

async function getFreePort() {
  const server = createServer().listen(0);
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  return port;
}

async function withServer(requests, env = process.env) {
  const port = await getFreePort();
  const server = spawn(process.execPath, [next, 'start', '-p', String(port)], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'inherit'],
    env,
  });
  const request = async (
    path,
    headers = {},
    signal = AbortSignal.timeout(READY_MS)
  ) => {
    const response = await fetch(`http://localhost:${port}${path}`, {
      headers: { 'Accept-Language': 'fr', ...headers },
      signal,
    });
    if (!response.ok) throw new Error(`${path} returned ${response.status}`);
    return response.text();
  };
  try {
    const deadline = Date.now() + READY_MS;
    for (;;) {
      try {
        await request(
          '/',
          {},
          AbortSignal.timeout(Math.max(0, deadline - Date.now()))
        );
        break;
      } catch (error) {
        if (server.exitCode !== null || Date.now() > deadline) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    return await requests(request);
  } finally {
    server.kill();
    if (server.exitCode === null) await once(server, 'exit');
  }
}

function removeScripts(html) {
  let previous;
  do {
    previous = html;
    html = html.replace(/<script\b[\s\S]*?<\/script[^>]*>/gi, '');
  } while (html !== previous);
  return html;
}

/**
 * The French translations in an RSC payload: the root's `translations` prop,
 * and the `{ locale, translations }` each seed resolves to.
 */
function readTranslations(payload) {
  const found = [];
  let provider;
  for (const match of payload.matchAll(
    /"translations":\{"fr":|"locale":"fr","translations":(?!\{"fr":)/g
  )) {
    const start = match.index + match[0].length;
    let depth = 0;
    let inString = false;
    for (let index = start; index < payload.length; index++) {
      const character = payload[index];
      if (inString) {
        if (character === '\\') index++;
        else if (character === '"') inString = false;
      } else if (character === '"') inString = true;
      else if (character === '{') depth++;
      else if (character === '}' && --depth === 0) {
        const hashes = Object.keys(JSON.parse(payload.slice(start, index + 1)));
        if (match[0].startsWith('"translations"')) provider = hashes;
        found.push(hashes);
        break;
      }
    }
  }
  const rootIndex = found.findIndex((hashes) => hashes.includes(SHIPPED));
  return {
    provider,
    rootSet: found[rootIndex] ?? [],
    seeds: found.filter(
      (hashes, index) => hashes !== provider && index !== rootIndex
    ),
  };
}

// Partial Prefetching embeds a second Flight render in this fixture's only
// binary rows, so check translation delivery separately for each render.
function readRenders(payload) {
  const rows = /[\da-f]+:o([\da-f]+),/g;
  const bytes = Buffer.from(payload).toString('latin1');
  let start = 0;
  let current = '';
  let prefetch = '';
  for (let row; (row = rows.exec(bytes));) {
    current += bytes.slice(start, row.index);
    start = rows.lastIndex + Number.parseInt(row[1], 16);
    prefetch += bytes.slice(rows.lastIndex, start);
    rows.lastIndex = start;
  }
  return {
    ...readTranslations(current + bytes.slice(start)),
    prefetch: prefetch ? readTranslations(prefetch) : undefined,
  };
}

function readPayload(payload) {
  return {
    ...readRenders(payload),
    sent: Object.keys(catalog).filter((hash) => payload.includes(`"${hash}":`)),
    otherLocale: chineseTexts.some((text) => payload.includes(text)),
  };
}

function readPage(html) {
  return {
    markup: removeScripts(html),
    ...readPayload(
      [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)]
        .map((match) => JSON.parse(match[1]))
        .join('')
    ),
  };
}

let failed = 0;
function check(name, passed, detail = '') {
  if (!passed) failed++;
  console.log(
    `${passed ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`
  );
}

const same = (a, b) => [...a].sort().join() === [...b].sort().join();
const text = (hash) =>
  typeof catalog[hash] === 'string' ? catalog[hash] : catalog[hash]?.c;
const catalogWithout = (...hashes) =>
  Object.keys(catalog).filter((hash) => !hashes.includes(hash));
const ordersOwn = [ORDERS_CLIENT_T, ORDERS_USE_GT, ORDERS_SAVE, ORDERS_PACKED];

async function checkSegments(request) {
  const page = (path, locale = 'fr') =>
    request(path, { 'Accept-Language': locale }).then(readPage);
  const [
    home,
    orders,
    history,
    wrapped,
    englishOrders,
    englishHistory,
    navigation,
    about,
  ] = await Promise.all([
    page('/'),
    page('/orders'),
    page('/orders/history'),
    page('/orders/wrapped'),
    page('/orders', 'en'),
    page('/orders/history', 'en'),
    request('/orders', NAVIGATION_FROM_HOME).then(readPayload),
    page('/about'),
  ]);
  // Both pages use SharedClient, but only /orders marks its page, so the layout supplies it once.
  const layout = [ORDERS_LAYOUT_T, SHARED_T, SHARED_USE_GT];
  const placed = [...layout, ...ordersOwn];
  const retained = [CLIENT_T, USE_GT, SHIPPED, DELIVERED, RETURNED];
  check(
    'the disabled provider sends no keys and the nested root segment supplies unplaced messages on each request',
    [home, orders, history, about].every(
      ({ provider, rootSet, otherLocale }) =>
        provider?.length === 0 &&
        !otherLocale &&
        retained.every((hash) => rootSet.includes(hash)) &&
        placed.every((hash) => !rootSet.includes(hash))
    ),
    `root ${home.rootSet.join(', ')}`
  );
  check(
    'a marked server-only page renders without a seed or unrelated client keys',
    about.markup.includes('About') &&
      !about.seeds.length &&
      placed.every((hash) => !about.sent.includes(hash))
  );
  check(
    'the embedded prefetch has the same root and route catalogs as the primary render',
    [home, orders, history, navigation, about].every(
      ({ rootSet, seeds, prefetch }) =>
        prefetch &&
        same(prefetch.rootSet, rootSet) &&
        same(prefetch.seeds.flat(), seeds.flat()) &&
        prefetch.seeds.length === seeds.length
    )
  );
  check(
    '/ preserves the explicit catalog override and sends no orders messages',
    home.markup.includes('Traduction manuelle') &&
      home.markup.includes(text(SHIPPED)) &&
      placed.every((hash) => !home.sent.includes(hash))
  );
  check(
    '/orders receives separate layout and page translations',
    orders.seeds.length === 2 &&
      orders.seeds.some((seed) => same(seed, layout)) &&
      orders.seeds.some((seed) => same(seed, ordersOwn)) &&
      placed.every((hash) => orders.markup.includes(text(hash))),
    `seeds ${orders.seeds.join(' | ')}`
  );
  check(
    'navigating from / to /orders sends both marked segments without resending the root',
    !navigation.otherLocale &&
      !navigation.rootSet.length &&
      navigation.provider === undefined &&
      navigation.seeds.length === 2 &&
      navigation.seeds.some((seed) => same(seed, layout)) &&
      navigation.seeds.some((seed) => same(seed, ordersOwn)),
    `navigation seeds ${navigation.seeds.join(' | ')}`
  );
  check(
    'the unmarked /orders/history inherits only the layout seed and excludes /orders page keys',
    history.seeds.length === 1 &&
      same(history.seeds[0], layout) &&
      layout.every((hash) => history.markup.includes(text(hash))) &&
      ordersOwn.every((hash) => !history.sent.includes(hash)),
    `seeds ${history.seeds.join(' | ')}`
  );
  check(
    'the wrapped route inherits the translated layout without its own seed',
    wrapped.seeds.length === 1 &&
      same(wrapped.seeds[0], layout) &&
      layout.every((hash) => wrapped.markup.includes(text(hash)))
  );
  check(
    'both English pages render source messages without sending translations',
    englishOrders.markup.includes('Packed today') &&
      englishHistory.markup.includes(
        'A string from useGT in a client component both pages use.'
      ) &&
      [englishOrders, englishHistory].every(({ sent }) => sent.length === 0)
  );
}

if (existsSync(distDir)) {
  console.error(
    `${distDir} exists, and this check builds into it. Stop any next dev or next start of this app and remove it first.`
  );
  process.exit(1);
}
if (existsSync(staticRoute)) {
  console.error(
    `${staticRoute} exists, and this check copies a fixture into it. Move it away first.`
  );
  process.exit(1);
}

try {
  await withServer(checkSegments, build('turbopack', 'segments'));
} finally {
  rmSync(distDir, { recursive: true, force: true });
}
if (process.argv.includes('--segments')) process.exit(failed ? 1 : 0);

check(
  'the catalog holds every <T> and useGT() message of both pages',
  [
    SERVER_T,
    CLIENT_T,
    ORDERS_SERVER_T,
    ORDERS_CLIENT_T,
    ORDERS_LAYOUT_T,
    SHARED_T,
    USE_GT,
    ORDERS_USE_GT,
    ORDERS_SAVE,
    ORDERS_PACKED,
    SHARED_USE_GT,
    ORDERS_SERVER_USE_GT,
    SHIPPED,
    DELIVERED,
    RETURNED,
    GET_GT,
  ].every((hash) => hash in catalog)
);
// A message the compiler hashes but the CLI does not extract renders untranslated.
const generated = mkdtempSync(join(tmpdir(), 'gt-generate-'));
const output = join(generated, '[locale].json');
writeFileSync(
  join(generated, 'gt.config.json'),
  JSON.stringify({
    defaultLocale: 'en',
    src: ['app', 'static-route'].map((dir) => `${dir}/**/*.{js,jsx,ts,tsx}`),
    files: { gt: { output } },
  })
);
execFileSync(
  join(root, 'node_modules/.bin/gt'),
  ['generate', '-c', join(generated, 'gt.config.json'), '--omit-config-ids'],
  { cwd: root, stdio: 'ignore' }
);
const extracted = JSON.parse(readFileSync(join(generated, 'en.json'), 'utf8'));
rmSync(generated, { recursive: true });
const unextracted = Object.keys(catalog).filter((hash) => !(hash in extracted));
check(
  'the CLI extracts every message the catalog translates',
  unextracted.length === 0,
  unextracted.join(', ')
);
if (failed) process.exit(1);

const summary = [];
try {
  for (const [bundler, split, withStaticRoute] of [
    ['turbopack', false],
    ['turbopack', true],
    ['turbopack', true, true],
    ['webpack', true],
  ]) {
    rmSync(staticRoute, { recursive: true, force: true });
    if (withStaticRoute) {
      cpSync(join(root, 'static-route'), staticRoute, { recursive: true });
    }
    build(bundler, split);
    const [home, orders, navigation, staticPage] = await withServer((request) =>
      Promise.all([
        request('/').then(readPage),
        request('/orders').then(readPage),
        request('/orders', NAVIGATION_FROM_HOME).then(readPayload),
        withStaticRoute ? request('/slot').then(readPage) : readPage(''),
      ])
    );
    const name = `${bundler}, split ${split ? 'on' : 'off'}${
      withStaticRoute ? ', with a force-static route' : ''
    }`;
    const bySegment = split && bundler === 'turbopack';
    const shared = [SHARED_T, SHARED_USE_GT];

    check(
      `${name}: every payload carries one locale`,
      [home, orders, navigation, staticPage].every(
        ({ otherLocale }) => !otherLocale
      )
    );
    if (withStaticRoute) {
      check(
        `${name}: / sends from the root the client <T> of a parallel route beside a force-static page, which /slot does not seed`,
        home.rootSet.includes(PANEL_T) && !staticPage.seeds.length,
        `root ${home.rootSet.join(', ')}; /slot seeds ${staticPage.seeds.join(' | ')}`
      );
      check(
        `${name}: /slot renders its force-static page and the client <T> of its parallel route, in the default locale`,
        [STATIC_PAGE_TEXT, PANEL_TEXT].every((expected) =>
          staticPage.markup.includes(expected)
        )
      );
    }

    check(
      `${name}: renders every <T> and useGT() message of / in French`,
      home.markup.includes(SERVER_TEXT) &&
        [
          CLIENT_T,
          SHARED_T,
          USE_GT,
          SHARED_USE_GT,
          SHIPPED,
          DELIVERED,
          RETURNED,
          GET_GT,
        ].every((hash) => home.markup.includes(text(hash)))
    );
    check(
      `${name}: renders every <T> and useGT() message of /orders in French`,
      [
        ORDERS_SERVER_T,
        ORDERS_CLIENT_T,
        ORDERS_LAYOUT_T,
        SHARED_T,
        ORDERS_USE_GT,
        ORDERS_SAVE,
        ORDERS_PACKED,
        SHARED_USE_GT,
        ORDERS_SERVER_USE_GT,
        SHIPPED,
        DELIVERED,
        RETURNED,
      ].every((hash) => orders.markup.includes(text(hash)))
    );

    const serverOnly = split
      ? [SERVER_T, ORDERS_SERVER_T, ORDERS_SERVER_USE_GT, GET_GT]
      : [];
    check(
      `${name}: / sends ${
        !split
          ? 'every translation'
          : bySegment
            ? 'every translation but those only servers render and those only the client components of /orders and its layout render'
            : 'every translation but those only servers render'
      }`,
      same(
        home.sent,
        catalogWithout(
          ...serverOnly,
          ...(bySegment ? [...ordersOwn, ORDERS_LAYOUT_T] : [])
        )
      ),
      `sent ${home.sent.join(', ')}`
    );
    check(
      `${name}: a navigation from / to /orders leaves the root's translations out`,
      !navigation.rootSet.length,
      `root ${navigation.rootSet.join(', ')}`
    );
    check(
      `${name}: / and a navigation from it to /orders send every client message of /orders`,
      [...ordersOwn, ORDERS_LAYOUT_T, ...shared, SHIPPED].every(
        (hash) =>
          home.rootSet.includes(hash) || navigation.seeds.flat().includes(hash)
      )
    );
    if (bySegment) {
      check(
        `${name}: / seeds the translations its client components use, and the root sends none of them`,
        ![CLIENT_T, ...shared].some((hash) => home.rootSet.includes(hash)) &&
          same(home.seeds.flat(), [CLIENT_T, ...shared]),
        `root ${home.rootSet.join(', ')}; seeds ${home.seeds.join(' | ')}`
      );
      check(
        `${name}: /orders and a navigation to it seed the translations of its layout and of its page, each in its own seed`,
        [orders, navigation].every(
          ({ rootSet, seeds }) =>
            ![...ordersOwn, ORDERS_LAYOUT_T, ...shared].some((hash) =>
              rootSet.includes(hash)
            ) &&
            seeds.length === 2 &&
            seeds.some((seed) => same(seed, [ORDERS_LAYOUT_T])) &&
            seeds.some((seed) => same(seed, [...ordersOwn, ...shared]))
        ),
        `seeds ${orders.seeds.join(' | ')}; navigation seeds ${navigation.seeds.join(' | ')}`
      );
      check(
        `${name}: the root sends the translations a message built at runtime can read, and no seed does`,
        [home, orders].every(({ rootSet, seeds }) =>
          [SHIPPED, DELIVERED, RETURNED, USE_GT].every(
            (hash) => rootSet.includes(hash) && !seeds.flat().includes(hash)
          )
        )
      );
    } else {
      check(
        `${name}: seeds no page or layout`,
        [home, orders, navigation].every(({ seeds }) => !seeds.length)
      );
    }
    summary.push(
      `${name}: catalog entries of ${Object.keys(catalog).length} in the RSC payload of / ${home.sent.length}, of /orders ${orders.sent.length}, of a navigation from / to /orders ${navigation.sent.length}${
        withStaticRoute ? `, of /slot ${staticPage.sent.length}` : ''
      }`
    );
  }
} finally {
  rmSync(distDir, { recursive: true, force: true });
  rmSync(staticRoute, { recursive: true, force: true });
}

console.log(`\n${summary.join('\n')}`);

if (failed) {
  console.error(`\n${failed} checks failed`);
  process.exit(1);
}
console.log('\nEvery check passed');
