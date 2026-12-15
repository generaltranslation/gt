import fs, {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { withGTConfig } from '../../../config';
import { writeHashManifest } from '../../hash-extraction/manifest';
import { writeSegmentHashes } from '../ownership';

const shared = '1111111111111111';
const other = '2222222222222222';
const component = (hash: string) =>
  `(0,b.jsx)(c.T,{_hash:"${hash}",children:"Hello"})`;

function fixture(appDir = 'src/app') {
  const root = mkdtempSync(join(tmpdir(), 'gt-segments-'));
  const projectDir = join(root, 'shop');
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const distDir = join(projectDir, 'build');
  const paths = {
    appDir,
    projectPrefix: 'shop',
    projectDir,
    pageExtensions: ['tsx'],
  };
  const routes: Record<string, string> = {};
  function put(file: string, code: string) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, code);
    return file;
  }
  const write = (file: string, code: string) => put(join(distDir, file), code);
  function chunk(id: number, body: string) {
    return write(
      `static/chunks/${id}.js`,
      `(globalThis.TURBOPACK||(globalThis.TURBOPACK=[])).push(["object"==typeof document?document.currentScript:void 0,${id},a=>{${body}}]);`
    );
  }
  function segment(name: string, { manual = false, mapped = '' } = {}) {
    const id = appDir + '/' + name;
    const source = put(
      join(projectDir, id + '.tsx'),
      `import {GTSegment} from "gt-next";export default ()=>(
<GTSegment${manual ? ' _experimentalSegmentId="' + id + '"' : ''}>Hello</GTSegment>)`
    );
    const code = `module.exports=[42,a=>{a.s(["default",0,function(){return(0,b.jsx)(c.f,{_experimentalSegmentId:"${id}",children:"Hello"})}])}]`;
    const file = 'server/chunks/ssr/' + name.replaceAll('/', '-') + '.js';
    write(file, code);
    write(
      file + '.map',
      JSON.stringify({
        version: 3,
        sources: [],
        sections: [
          {
            offset: { line: 0, column: code.indexOf('_experimentalSegmentId') },
            map: {
              version: 3,
              sources: [mapped ? '../../../../' + mapped + '.tsx' : source],
              names: ['_experimentalSegmentId'],
              mappings: 'AACAA',
            },
          },
        ],
      })
    );
    return `R.c("${file}")`;
  }
  function page(name: string, ids: number[], server: string, layout?: string) {
    const entry = name + '/page';
    const base = 'server/app/' + entry;
    routes['/' + entry] = 'app/' + entry + '.js';
    write('server/app-paths-manifest.json', JSON.stringify(routes));
    write(
      'build-manifest.json',
      JSON.stringify({
        chunkLoadingGlobal: 'TURBOPACK',
        pages: {},
        rootMainFiles: [],
        pagesChunkGroupBootstrapParams: routes,
      })
    );
    write(base + '.js', server);
    write(base + '/react-loadable-manifest.json', '{}');
    const layoutEntry = layout
      ? `"[project]/shop/${appDir}/${layout}":l[0],`
      : '';
    return write(
      base + '_client-reference-manifest.js',
      `(() => {
      const p0="static/chunks/";
      const s=[${ids.map((id) => 'p0+"' + id + '.js"').join(',')}];
      const r=(start,n)=>s.slice(start,start+n);
      const l=[[s[0]]];
      const e=(id,chunks)=>({id,chunks});
      const m={"clientModules":{${ids.map((id) => '"client' + id + '":e(' + id + ',l[0])').join(',')}},"entryJSFiles":{${layoutEntry}"[project]/shop/${appDir}/${entry}":r(0,${ids.length})}};
      (globalThis.__RSC_MANIFEST ??= {})["/${entry}"]=m;
    })();`
    );
  }
  const collect = () =>
    writeSegmentHashes(distDir, paths, writeHashManifest(distDir));
  return { paths, distDir, chunk, page, segment, collect, write };
}

it('maps a marked layout and two static owners, vetoing a repeated file on an unmarked child', () => {
  const { chunk, segment, page, collect } = fixture();
  chunk(12345, component(shared));
  chunk(23456, `t({$_hash:"${other}",$_tree:"Hello"})`);
  const layout = segment('nest/layout');
  page(
    'nest/a',
    [12345, 23456],
    layout + '\n' + segment('nest/a/page'),
    'nest/layout'
  );
  page('second', [23456], segment('second/page'));
  expect(collect()).toEqual({
    'src/app/nest/layout': [shared],
    'src/app/nest/a/page': [shared, other],
    'src/app/second/page': [other],
  });
  page('nest/b', [12345], layout, 'nest/layout');
  expect(collect()).toEqual({
    'src/app/nest/a/page': [other],
    'src/app/second/page': [other],
  });
});

it.each([
  ['app', '[id]', '[id]'],
  ['app', '[id]', '%5Bid%5D'],
  [
    'src/app',
    '[locale]/(shop)/(sale)/[...slug]',
    '%5Blocale%5D/%28shop%29/%28sale%29/%5B...slug%5D',
  ],
  [
    'src/app',
    '(shop)/@modal/(.)item/[id]',
    '%28shop%29/%40modal/%28.%29item/%5bid%5d',
  ],
])('matches %s/%s to the source map spelling %s', (appDir, route, encoded) => {
  const { chunk, page, segment, collect } = fixture(appDir);
  chunk(12345, component(shared));
  page(
    route,
    [12345],
    segment(route + '/page', { mapped: `${appDir}/${encoded}/page` })
  );
  expect(collect()).toEqual({ [`${appDir}/${route}/page`]: [shared] });
});

it.each([
  'app/%5Bid%5D',
  'src/app/%5Bslug%5D',
  'src/app/%255Bid%255D',
  'src/app%2F%5Bid%5D',
  'src/app%5C%5Bid%5D',
  'src/app/other/%2e%2e/%5Bid%5D',
  'src/app/other/../%5Bid%5D',
  'src/app/%5Bid%5',
])('rejects a nonmatching or ambiguous source map path %s', (source) => {
  const { chunk, page, segment, collect } = fixture();
  chunk(12345, component(shared));
  page('[id]', [12345], segment('[id]/page', { mapped: source + '/page' }));
  chunk(23456, component(other));
  page('plain', [23456], segment('plain/page'));
  expect(collect()).toEqual({ 'src/app/plain/page': [other] });
});

it('delegates a marked useGT tag unless another chunk contains the same unmarked hash', () => {
  const { chunk, page, segment, collect } = fixture();
  chunk(12345, `t({$_hash:"${shared}",$_t:1})\`Save\``);
  page('a', [12345], segment('a/page'));
  expect(collect()).toEqual({ 'src/app/a/page': [shared] });

  chunk(23456, `m({$_hash:"${shared}"})\`Save\``);
  page('b', [23456], segment('b/page'));
  expect(collect()).toEqual({});
});

it('runs before the existing hook in a custom distDir and leaves bundles untouched', async () => {
  const { paths, distDir, chunk, segment, page } = fixture();
  const client = chunk(12345, component(shared));
  const before = readFileSync(client, 'utf8');
  page('sale', [12345], segment('sale/page'));
  const previous = vi.fn(async () => {
    expect(
      JSON.parse(
        readFileSync(join(distDir, 'server/gt-segment-hashes.json'), 'utf8')
      )
    ).toEqual({ 'src/app/sale/page': [shared] });
  });
  vi.stubEnv('TURBOPACK', '1');
  const original = fs.existsSync;
  const exists = vi
    .spyOn(fs, 'existsSync')
    .mockImplementation((file) => file === 'src/app' || original(file));
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(paths.projectDir);
  try {
    const config = withGTConfig(
      {
        turbopack: { root: dirname(paths.projectDir) },
        compiler: { runAfterProductionCompile: previous },
      },
      {
        defaultLocale: 'en',
        experimentalCompilerOptions: {
          type: 'swc',
          generateHashManifest: true,
        },
      }
    );
    const metadata = { projectDir: paths.projectDir, distDir: 'build' };
    await config.compiler!.runAfterProductionCompile!(metadata);
    expect(previous).toHaveBeenCalledExactlyOnceWith(metadata);
    expect(readFileSync(client, 'utf8')).toBe(before);
  } finally {
    cwd.mockRestore();
    exists.mockRestore();
    vi.unstubAllEnvs();
  }
});

it.each([
  [
    'plain import',
    'a.v(b=>Promise.all(["static/chunks/12345.js"].map(c=>a.l(c))).then(()=>b(88888)))',
  ],
  [
    'React.lazy without a new file',
    'a.v(b=>Promise.resolve().then(()=>b(12345)))',
  ],
  ['transitive dependency', 'const dependency=a.i(12345)'],
  ['unassigned copy', component(shared)],
  ['msg', `(0,x.msg)({$_hash:"${shared}"})`],
  ['minified local tag', `h({$_hash:"${shared}"})`],
  ['unknown occurrence', `const obj={_hash:"${shared}"}`],
])(
  'vetoes %s across all owners even when absent from loadable files',
  (_, loader) => {
    const { chunk, page, segment, collect } = fixture();
    chunk(12345, component(shared));
    chunk(23456, component(other));
    chunk(34567, loader);
    page('a', [12345, 23456], segment('a/page'));
    page('b', [12345], segment('b/page'));
    expect(collect()).toEqual({ 'src/app/a/page': [other] });
  }
);

it('vetoes next/dynamic loadable files and ambiguous tags in a covered chunk', () => {
  const { chunk, page, segment, collect, write } = fixture();
  chunk(12345, component(shared));
  chunk(23456, component(other) + `;h({$_hash:"${other}"})`);
  page('a', [12345, 23456], segment('a/page'));
  write(
    'server/app/a/page/react-loadable-manifest.json',
    JSON.stringify({ module: { files: ['static/chunks/12345.js'] } })
  );
  expect(collect()).toEqual({});
});

it('rejects manual IDs, strings, unmarked entries and a different project prefix', () => {
  const { chunk, page, segment, collect, paths } = fixture();
  chunk(12345, component(shared));
  page('a', [12345], segment('a/page', { manual: true }));
  expect(collect()).toEqual({});
  page(
    'a',
    [12345],
    'const text = "src/app/a/page"; const props = {_experimentalSegmentId:"HOISTED"}'
  );
  expect(collect()).toEqual({});
  page('a', [12345], segment('a/page'));
  paths.projectPrefix = 'other/shop';
  expect(collect()).toEqual({});
});

it.each([
  'server/chunks/ssr/a-page.js.map',
  'server/app/a/page_client-reference-manifest.js',
  'static/chunks/12345.js',
])('falls back when %s is missing', (file) => {
  const { chunk, page, segment, collect, distDir } = fixture();
  chunk(12345, component(shared));
  page('a', [12345], segment('a/page'));
  expect(collect()).toEqual({ 'src/app/a/page': [shared] });
  rmSync(join(distDir, file));
  expect(collect()).toEqual({});
});

it('clears prior assignments for an unsupported compiler output', () => {
  const { chunk, page, segment, collect, distDir } = fixture();
  chunk(12345, component(shared));
  page('a', [12345], segment('a/page'));
  expect(collect()).toEqual({ 'src/app/a/page': [shared] });
  writeSegmentHashes(distDir, undefined, writeHashManifest(distDir));
  expect(
    readFileSync(join(distDir, 'server/gt-segment-hashes.json'), 'utf8')
  ).toBe('{}');
});

it('never executes unsupported manifest code', () => {
  const { chunk, page, segment, collect } = fixture();
  chunk(12345, component(shared));
  const file = page('a', [12345], segment('a/page'));
  writeFileSync(file, 'globalThis.__gtManifestExecuted=true');
  expect(collect()).toEqual({});
  expect(globalThis).not.toHaveProperty('__gtManifestExecuted');
});
