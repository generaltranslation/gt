import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from '@babel/parser';
import { expect, it, onTestFinished } from 'vitest';
import { injectSegment, enrollInjected, segmentToken } from '../automatic';

const file = 'src/app/(shop)/[id]/page.tsx';
const id = 'src/app/(shop)/[id]/page';

it('preserves the default export, nested helpers, branch returns and translation evidence', () => {
  const input = [
    'export const revalidate = 20;',
    'export default async function Page({params}) {',
    '  const __gtRoute = await params;',
    '  function helper(){return <aside/>}',
    '  if (__gtRoute.hide) return null;',
    '  return (globalThis.GTE1_x, <Content/>);',
    '}',
  ].join('\n');
  const result = injectSegment(input, file, undefined);
  expect(result).toContain('export const revalidate = 20;');
  expect(result).toContain('export default async function Page({params})');
  expect(result).toContain('function helper(){return <aside/>}');
  expect(result).toContain('globalThis.GTE1_x, <Content/>');
  expect(result).toContain('renderSegment as __gtRoute_');
  expect(result.split(segmentToken(id))).toHaveLength(3);
  expect(result.split(JSON.stringify(id))).toHaveLength(3);
  expect(() =>
    parse(result, { sourceType: 'module', plugins: ['jsx'] })
  ).not.toThrow();
});

it('wraps the entire concise arrow result even with a comma expression', () => {
  const output = injectSegment(
    'export default () => (log(), <View/>)',
    'app/sub/layout.jsx',
    ['jsx']
  );
  expect(output).toContain('"app/sub/layout",(log(), <View/>)');
  expect(() =>
    parse(output, { sourceType: 'module', plugins: ['jsx'] })
  ).not.toThrow();
});

it.each([
  'app/layout.v2/page.tsx',
  'app/layout.v2/layout.tsx',
  'src/app/layout.v2/page.jsx',
  'src/app/layout.v2/layout.jsx',
])('injects a segment under a dotted route folder in %s', (path) => {
  const route = path.slice(0, path.lastIndexOf('.'));
  const result = injectSegment('export default () => <main/>', path, undefined);
  expect(result).toContain(segmentToken(route));
  expect(result).toContain(JSON.stringify(route));
});

it.each([
  ["'use client'; export default () => <Client/>", file],
  ["'use cache'; export default () => <View/>", file],
  ["export default function A(){'use cache: private';return 1}", file],
  ["export { default } from './Page'", file],
  ["import Page from './Page'; export default Page", file],
  ['export default function Missing(){notFound()}', file],
  ['const globalThis = null; export default () => 42', file],
  ['enum globalThis { foo } export default () => 42', file],
  [
    'namespace globalThis { export const foo = 1 } export default () => 42',
    file,
  ],
  [
    "import { GTSegment as S } from 'gt-next/experimental/chunks'; export default () => <S/>",
    file,
  ],
  ['export default () => 1', 'app/layout.tsx'],
  ['export default () => 1', 'src/app/layout.tsx'],
  ['export default () => 1', 'app/shop/error.tsx'],
  ['export default () => 1', 'app/shop/loading.tsx'],
  ['export default () => 1', 'app/shop/not-found.tsx'],
  ['export default () => 1', 'app/_test/page.tsx'],
  ['export default () => 1', 'app/shop/page.js'],
  ['export default () => 1', '../ui/app/shop/page.tsx'],
])('leaves %s in %s unchanged', (source, path) => {
  expect(injectSegment(source, path, ['tsx'])).toBe(source);
});

it('rejects layouts that could override translations in the injected subtree', () => {
  expect(() =>
    injectSegment(
      "import { GTSegment as Custom } from 'gt-next'; export default ({children}) => <Custom translations={data}>{children}</Custom>",
      'app/shop/layout.tsx',
      undefined
    )
  ).toThrow(/Disable autoInject/);
});

it('enrolls only compiled route markers and preserves the manual segments', () => {
  const dist = mkdtempSync(join(tmpdir(), 'gt-injected-'));
  onTestFinished(() => rmSync(dist, { recursive: true, force: true }));
  const server = join(dist, 'server/chunks');
  mkdirSync(server, { recursive: true });
  const manual = 'src/app/other/page';
  const routes = {
    entries: new Set([id, manual, 'src/app/unused/page']),
    segments: new Set([manual]),
    hosts: new Map<string, Set<string>>(),
  };
  writeFileSync(
    join(server, 'a.js'),
    'globalThis.' + segmentToken(id) + '; "GTS1_blue"'
  );
  writeFileSync(
    join(server, 'b.js.map'),
    'globalThis.' + segmentToken('src/app/unused/page')
  );
  enrollInjected(dist, routes);
  expect(routes.segments).toEqual(new Set([manual, id]));
  writeFileSync(
    join(server, 'c.js'),
    'globalThis.' + segmentToken('src/app/unknown/page')
  );
  expect(() => enrollInjected(dist, routes)).toThrow(/Unrecognized automatic/);
});
