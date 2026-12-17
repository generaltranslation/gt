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
import { expect, it, onTestFinished } from 'vitest';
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
  expect(typeof helper).toBe('string');
  expect(resolve(app, String(helper))).toBe(
    join(distDir, 'internal/_join.mjs')
  );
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
  return discoverSegments(fixture(files), Object.keys(files));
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
  expect(discoverSegments(root, Object.keys(files), ['tsx'])).toEqual(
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
  expect(readOutputs(root, root, undefined, new Set(['app/page']))).toEqual(
    new Map([
      [
        'static/chunks/sw.js/bundle.js',
        { ...delivery(), segments: new Set(['app/page']) },
      ],
    ])
  );
});
