import { createHash } from 'node:crypto';
import {
  realpathSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { assert, expect, it, onTestFinished } from 'vitest';
import { readCatalogs } from '../catalogs';
import { discoverSegments } from '../segments';
import { readOutputs } from '../outputs';
import { delivery } from '../associate';
import { withTranslationChunks } from '../../../experimental/config';
import { distDir } from '../../nodeCompat';

function fixture(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'gt-discovery-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  for (const [file, source] of Object.entries(files)) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, source);
  }
  return root;
}

it('resolves the injected join helper from the app even for a sibling without gt-next', () => {
  const manifest = {
    format: 'gt-extract-manifest',
    version: 1,
    incomplete: false,
    scope: {
      project: 'apps/shop',
      include: ['packages/shared/*.js'],
      exclude: [],
    },
    files: [
      {
        path: 'packages/shared/load.js',
        digest: createHash('sha256').update('').digest('hex'),
        sites: [],
        diagnostics: [],
      },
    ],
  };
  const root = realpathSync(
    fixture({
      'package.json': JSON.stringify({ workspaces: ['apps/*', 'packages/*'] }),
      'apps/shop/package.json': '{}',
      'apps/shop/.gt/manifest.json': JSON.stringify(manifest),
      'packages/shared/load.js': '',
    })
  );
  const app = join(root, 'apps/shop');
  const config = withTranslationChunks(
    { turbopack: { resolveAlias: { existing: './local.js' } } },
    { manifestPath: join(app, '.gt/manifest.json') }
  );
  const aliases = config.turbopack?.resolveAlias;
  expect(aliases?.existing).toBe('./local.js');
  const helper = aliases?.['gt-next/internal/_join'];
  assert.isString(helper);
  expect(resolve(app, helper)).toBe(join(distDir, 'internal/_join.mjs'));
});

const imports =
  "import { GTSegment as Segment } from 'gt-next/experimental/chunks';";
const layout = `${imports}
  import { GTProvider as Provider } from 'gt-next';
  export default function Layout({ children }) {
    return <html><body><Provider disableProviderStreaming>
      <Segment id="HOISTED">{children}</Segment>
    </Provider></body></html>;
  }`;

function discover(files: Record<string, string>) {
  return discoverSegments(fixture(files), Object.keys(files), undefined)
    .segments;
}

it('only enrolls unconditional, import-bound boundaries and leaves unwrapped entries to a proven ancestor', () => {
  const ids = discover({
    'src/app/layout.tsx': layout,
    'src/app/page.tsx': 'export default () => <View />',
    'src/app/help/layout.jsx': `${imports} export default ({children}) => <Segment id="src/app/help/layout">{children}</Segment>`,
    'src/app/help/page.jsx':
      "import { Segment } from './other'; export default () => <Segment id='src/app/help/page'/>",
    'src/app/shop/page.jsx': `${imports} export default async function Page() { const x = await load(); return <Segment id="src/app/shop/page">{x}</Segment>; }`,
  });
  expect(ids).toEqual(new Set(['src/app/help/layout', 'src/app/shop/page']));
});

it('allows a nested layout shell to forward children without claiming a spread slot', () => {
  const files = {
    'app/layout.tsx': layout,
    'app/shop/layout.tsx': `${imports}
      import Shell from './Shell';
      export default function Layout({ children, ...props }) {
        return <Segment id="app/shop/layout"><Shell {...props}>{children}</Shell></Segment>;
      }`,
  };
  const { segments, hosts } = discoverSegments(
    fixture(files),
    Object.keys(files),
    undefined
  );
  expect([...segments]).toEqual(['app/shop/layout']);
  expect(hosts.get('app/shop/layout')).toEqual(new Set());
});

it('accepts a renamed parameter without inferring a slot from the alias', () => {
  const files = {
    'app/layout.tsx': layout,
    'app/shop/layout.tsx': `${imports}
      export default ({ children, params: routeParams, cart: basket }) =>
        <Segment id="app/shop/layout">
          <Shell params={routeParams}>{children}</Shell>
          {basket}
        </Segment>`,
  };
  const { segments, hosts } = discoverSegments(
    fixture(files),
    Object.keys(files),
    undefined
  );
  expect([...segments]).toEqual(['app/shop/layout']);
  expect(hosts.get('app/shop/layout')).toEqual(new Set());
});

it('keeps named slot verification direct when children are wrapped', () => {
  const files = {
    'app/layout.tsx': layout,
    'app/shop/layout.tsx': `${imports}
      export default ({ children, cart, menu }) =>
        <Segment id="app/shop/layout">
          <main><>{children}</>{cart}</main>
          {menu}
        </Segment>`,
  };
  const { hosts } = discoverSegments(
    fixture(files),
    Object.keys(files),
    undefined
  );
  expect(hosts.get('app/shop/layout')).toEqual(new Set(['menu']));
});

it.each([
  ['children', '<Shell content={children}/>'],
  ['children', '<Shell>{ready && children}</Shell>'],
  ['children', '<Shell>{() => children}</Shell>'],
  ['children', '<Shell>{children}{children}</Shell>'],
  ['children', '<Shell {...arguments[0]}>{children}</Shell>'],
  ['children', '<Shell other={eval("children")}>{children}</Shell>'],
  ['children, "children": copy', '<Shell copy={copy}>{children}</Shell>'],
  ['children, children: copy', '<Shell copy={copy}>{children}</Shell>'],
  ['children, [key]: copy', '<Shell copy={copy}>{children}</Shell>'],
])('rejects ambiguous layout forwarding through %s in %s', (props, body) => {
  expect(() =>
    discover({
      'app/layout.tsx': layout,
      'app/shop/layout.tsx': `${imports} export default function Layout({${props}}) {
      return <Segment id="app/shop/layout">${body}</Segment>;
    }`,
    })
  ).toThrow(/app\/shop\/layout/);
});

it.each([
  "const { GTProvider: Reset } = require('gt-next');",
  "const Reset = require('gt-next/compat').GTProvider;",
  "function Reset({children}) { const { GTProvider } = require('gt-react'); return <GTProvider>{children}</GTProvider> }",
  'const Reset = require(`gt-react/compat`).GTProvider;',
  "const { GTProvider: Reset } = await import('gt-next');",
  "import { GTProvider as Reset } from 'gt-next';",
  "import { GTProvider } from 'gt-next/compat'; const Reset = GTProvider;",
  "import * as GT from 'gt-next'; const Reset = GT.GTProvider;",
  "import { GTProvider } from 'gt-next'; function Reset({children}) { return <GTProvider disableProviderStreaming>{children}</GTProvider> }",
])('rejects a shell that could reset the provider (%s)', (provider) => {
  expect(() =>
    discover({
      'app/layout.tsx': layout,
      'app/shop/layout.tsx': `${imports}
      ${provider}
      export default ({children}) =>
        <Segment id="app/shop/layout"><Reset disableProviderStreaming>{children}</Reset></Segment>`,
    })
  ).toThrow(/app\/shop\/layout/);
});

it('ignores JSX comments around the root boundaries but still rejects additional children', () => {
  const commented = layout
    .replace('<body>', '{/* app shell */}<body>')
    .replace(
      '<Segment id="HOISTED">',
      '{/* translations */}<Segment id="HOISTED">'
    );
  expect(discover({ 'app/layout.tsx': commented })).toEqual(new Set());
  expect(() =>
    discover({
      'app/layout.tsx': commented.replace('{/* translations */}', '{extra}'),
    })
  ).toThrow(/app\/layout/);
});

it('allows static head metadata beside the root body only', () => {
  const head = '<head><meta name="color-scheme" content="light dark" /></head>';
  expect(
    discover({ 'app/layout.tsx': layout.replace('<body>', head + '<body>') })
  ).toEqual(new Set());
  for (const invalid of [
    layout.replace('<body>', '<head><Dynamic /></head><body>'),
    layout.replace('<body>', '<head>{dynamic}</head><body>'),
    layout.replace('<body>', '<head><meta {...props}/></head><body>'),
    layout.replace('<Segment', head + '<Segment'),
  ])
    expect(() => discover({ 'app/layout.tsx': invalid })).toThrow(
      /app\/layout/
    );
});

it('parses unwrapped TypeScript pages with angle-bracket type assertions', () => {
  expect(
    discover({
      'app/layout.tsx': layout,
      'app/typed/page.ts':
        "export default function Page() { return <string>'Title'; }",
    })
  ).toEqual(new Set());
});

it('does not infer owners from entries excluded by pageExtensions', () => {
  const files = {
    'app/layout.tsx': layout,
    'app/page.jsx': `${imports} export default () => <Segment id="app/page" />`,
  };
  const root = fixture(files);
  expect(discoverSegments(root, Object.keys(files), ['tsx']).segments).toEqual(
    new Set()
  );
  expect(() => discoverSegments(root, Object.keys(files), ['mdx'])).toThrow(
    /pageExtensions/
  );
});

it.each([
  'if (pending) return <View/>; return <Segment id="app/page"/>;',
  'return <main><Segment id="app/page"/><View/></main>;',
  'return <Segment id={id}/>;',
  'return <Segment id="app/page" {...props}/>;',
  'return <Segment id="app/wrong"/>;',
  'const Segment = Fake; return <Segment id="app/page"/>;',
])('rejects an ambiguous segment in a default export (%s)', (body) => {
  expect(() =>
    discover({
      'app/layout.tsx': layout,
      'app/page.jsx': `${imports} export default function Page() { ${body} }`,
    })
  ).toThrow(/app\/page/);
});

it.each([
  layout.replace(
    'disableProviderStreaming',
    'disableProviderStreaming={false}'
  ),
  layout.replace('HOISTED', 'app/layout'),
  layout.replace('{children}', '{other}'),
  layout.replace('{children}', '<main>{children}</main>'),
  layout.replace("from 'gt-next'", "from 'another-package'"),
])('requires a proven root with streaming disabled (case %#)', (source) => {
  expect(() => discover({ 'app/layout.jsx': source })).toThrow(/app\/layout/);
});

function configured(output: string, local = true) {
  return {
    env: {
      _GENERALTRANSLATION_LOCAL_TRANSLATION_ENABLED: String(local),
      _GENERALTRANSLATION_I18N_CONFIG_PARAMS: JSON.stringify({
        defaultLocale: 'en',
        locales: ['en', 'fr-CA', 'fr-CA', 'source', 'target'],
        customMapping: { source: { code: 'en' }, target: { code: 'fr' } },
        files: { gt: { output } },
      }),
    },
  };
}

it('reads only translated locales and replaces every placeholder relative to the app', () => {
  const table = { heading: ['Bienvenue', { c: 1 }] };
  const root = fixture({
    'locale/fr-CA/fr-CA.json': JSON.stringify(table),
    'locale/target/target.json': '{"heading":"Salut"}',
  });
  expect(
    readCatalogs(configured('locale/[locale]/[locale].json'), root)
  ).toEqual({ 'fr-CA': table, target: { heading: 'Salut' } });
});

it.each([{}, configured('all.json'), configured('[locale].json', false)])(
  'requires local output from withGTConfig (case %#)',
  (config) => {
    expect(() => readCatalogs(config, '.')).toThrow(/files.gt.output/);
  }
);

it.each([undefined, '[1]', 'null', '{', '{"k":1e400}', '{"k":[-0]}'])(
  'rejects missing, malformed or lossy translation tables (case %#)',
  (text) => {
    const root = fixture(text ? { 'fr-CA.json': text } : {});
    expect(() => readCatalogs(configured('[locale].json'), root)).toThrow(
      /fr-CA\.json/
    );
  }
);

it('normalizes Windows manifest paths and skips directories with JavaScript file names', () => {
  const entryJSFiles = {
    '[project]\\app\\page': ['\\_next\\static\\chunks\\sw.js\\bundle.js'],
  };
  const root = fixture({
    'server/app/route_client-reference-manifest.js/page_client-reference-manifest.js':
      'globalThis.__RSC_MANIFEST.page = ' + JSON.stringify({ entryJSFiles }),
    'static/chunks/sw.js/bundle.js': '',
  });
  expect(
    readOutputs(root, root, undefined, {
      segments: new Set(['app/page']),
      hosts: new Map(),
      entries: new Set(),
    })
  ).toEqual(
    new Map([
      [
        'static/chunks/sw.js/bundle.js',
        { ...delivery(), segments: new Set(['app/page']) },
      ],
    ])
  );
});

it.each([
  ['header, panel', '{header}{panel}', ['header', 'panel']],
  ['header, panel', '{header}<Shell panel={panel}/>', ['header']],
  ['header, panel', '{header}{panel && panel}', ['header']],
  ['panel', '{panel}{panel}', []],
  ['panel', '{panel}<Shell {...arguments[0]} />', []],
  ['panel', '{panel}{eval("panel")}', []],
  ['panel', '{panel}{() => panel}', []],
  ['panel', '{panel}{panel = replacement}', []],
  ['panel, ["panel"]: other', '{panel}', []],
  ['panel: other', '{other}', []],
  ['panel, ...rest', '{panel}', []],
  ['panel, panel: other', '{panel}', []],
  ['panel', '{panel as ReactNode}', []],
  ['panel', '{<View>{panel}</View>}', []],
] as const)(
  'records direct single-use slot bindings for %s %s',
  (props, body, expected) => {
    const files = {
      'app/layout.tsx': layout,
      'app/hub/layout.tsx': `${imports} export default function Hub({children,${props}}) {
      return <Segment id="app/hub/layout">{children}${body}</Segment>;
    }`,
      'app/other/layout.jsx': 'export default ({children}) => children',
    };
    const { segments, hosts } = discoverSegments(
      fixture(files),
      Object.keys(files),
      undefined
    );
    expect(segments).toEqual(new Set(['app/hub/layout']));
    expect(hosts).toEqual(
      new Map([
        ['app/layout', new Set()],
        ['app/hub/layout', new Set(expected)],
        ['app/other/layout', new Set()],
      ])
    );
  }
);

it('requires both the exact slot entry and its host in the extracted source tree', () => {
  const host = 'app/(group)/layout';
  const files = {
    'app/layout.tsx': layout,
    'app/(group)/layout.tsx': `${imports} export default ({children, panel}) =>
      <Segment id="app/(group)/layout">{children}{panel}</Segment>`,
    'app/(group)/@panel/loading.tsx': 'export default () => null',
    'app/(group)/sub/@panel/page.tsx': `${imports} export default () =>
      <Segment id="app/(group)/sub/@panel/page"/>`,
  };
  const entryJSFiles = {
    '[project]/app/(group)/@panel/loading': ['known.js', 'shared.js'],
    '[project]/app/(group)/@panel/error': ['shared.js'],
    '[project]/app/(group)/sub/@panel/page': ['missing-host.js'],
  };
  const root = fixture({
    ...files,
    'server/app/page_client-reference-manifest.js':
      'globalThis.__RSC_MANIFEST.page = ' + JSON.stringify({ entryJSFiles }),
    'static/chunks/other.js': '',
  });
  const routes = discoverSegments(root, Object.keys(files), undefined);
  const owned = { ...delivery(), segments: new Set([host]) };
  expect(readOutputs(root, root, undefined, routes)).toEqual(
    new Map([
      ['known.js', owned],
      ['shared.js', { ...owned, uncovered: true }],
      ['missing-host.js', { ...delivery(), uncovered: true }],
    ])
  );
});
