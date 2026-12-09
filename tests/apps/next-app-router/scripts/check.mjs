import { execFileSync, spawn } from 'node:child_process';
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

function build(bundler, split, hoistThreshold = '') {
  rmSync(distDir, { recursive: true, force: true });
  execFileSync(
    process.execPath,
    [next, 'build', ...(bundler === 'webpack' ? ['--webpack'] : [])],
    {
      cwd: root,
      stdio: ['ignore', 'ignore', 'inherit'],
      env: {
        ...process.env,
        CHECK_COMPILER: 'swc',
        CHECK_SPLIT: String(split),
        CHECK_HOIST_THRESHOLD: String(hoistThreshold),
      },
    }
  );
}

async function getFreePort() {
  const server = createServer().listen(0);
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  return port;
}

async function withServer(requests) {
  const port = await getFreePort();
  const server = spawn(process.execPath, [next, 'start', '-p', String(port)], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'inherit'],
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

/** The `translations` props in an RSC payload: the root's, then the seeds'. */
function readTranslations(payload) {
  const found = [];
  for (const match of payload.matchAll(/"translations":\{"fr":/g)) {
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
        found.push(Object.keys(JSON.parse(payload.slice(start, index + 1))));
        break;
      }
    }
  }
  const rootIndex = found.findIndex((hashes) => hashes.includes(SHIPPED));
  return {
    rootSet: found[rootIndex] ?? [],
    seeds: found.filter((_, index) => index !== rootIndex),
  };
}

function readPayload(payload) {
  return {
    ...readTranslations(payload),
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

check(
  'the catalog holds every <T> and useGT() message of both pages',
  [
    SERVER_T,
    CLIENT_T,
    ORDERS_SERVER_T,
    ORDERS_CLIENT_T,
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
  for (const [bundler, split, hoistThreshold, withStaticRoute] of [
    ['turbopack', false],
    ['turbopack', true],
    ['turbopack', true, 3],
    ['turbopack', true, '', true],
    ['webpack', true],
  ]) {
    rmSync(staticRoute, { recursive: true, force: true });
    if (withStaticRoute) {
      cpSync(join(root, 'static-route'), staticRoute, { recursive: true });
    }
    build(bundler, split, hoistThreshold);
    const [home, orders, navigation, staticPage] = await withServer((request) =>
      Promise.all([
        request('/').then(readPage),
        request('/orders').then(readPage),
        request('/orders', NAVIGATION_FROM_HOME).then(readPayload),
        withStaticRoute ? request('/slot').then(readPage) : readPage(''),
      ])
    );
    const name = `${bundler}, split ${split ? 'on' : 'off'}${
      hoistThreshold ? `, hoistThreshold ${hoistThreshold}` : ''
    }${withStaticRoute ? ', with a force-static route' : ''}`;
    const byPage = split && bundler === 'turbopack';
    // Placed with each page that uses it below the threshold.
    const shared = hoistThreshold > 2 ? [SHARED_T, SHARED_USE_GT] : [];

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
    const ordersOwn = [
      ORDERS_CLIENT_T,
      ORDERS_USE_GT,
      ORDERS_SAVE,
      ORDERS_PACKED,
    ];
    check(
      `${name}: / sends ${
        !split
          ? 'every translation'
          : byPage
            ? 'every translation but those only servers render and those only the client components of /orders render'
            : 'every translation but those only servers render'
      }`,
      same(
        home.sent,
        catalogWithout(...serverOnly, ...(byPage ? ordersOwn : []))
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
      [...ordersOwn, SHARED_T, SHARED_USE_GT, SHIPPED].every(
        (hash) =>
          home.rootSet.includes(hash) || navigation.seeds.flat().includes(hash)
      )
    );
    if (byPage) {
      check(
        `${name}: / seeds the translations only its client component uses`,
        !home.rootSet.includes(CLIENT_T) &&
          same(home.seeds.flat(), [CLIENT_T, ...shared]),
        `root ${home.rootSet.join(', ')}; seeds ${home.seeds.join(' | ')}`
      );
      check(
        `${name}: /orders and a navigation to it seed the translations only its client component uses`,
        !orders.rootSet.includes(ORDERS_CLIENT_T) &&
          same(orders.seeds.flat(), [...ordersOwn, ...shared]) &&
          same(navigation.seeds.flat(), [...ordersOwn, ...shared]),
        `seeds ${orders.seeds.join(' | ')}; navigation seeds ${navigation.seeds.join(' | ')}`
      );
      check(
        shared.length
          ? `${name}: both pages seed the translations they both use, and the root does not send them`
          : `${name}: the root sends the translations both pages use, and no seed does`,
        [home, orders].every(({ rootSet, seeds }) =>
          [SHARED_T, SHARED_USE_GT].every(
            (hash) =>
              rootSet.includes(hash) === !shared.length &&
              seeds.flat().includes(hash) === !!shared.length
          )
        )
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
        `${name}: seeds no page`,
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
