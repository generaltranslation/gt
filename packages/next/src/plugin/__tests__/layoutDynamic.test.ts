import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  findStaticRoutes,
  layoutMayMakeStatic,
  mayRenderStatically,
} from '../layoutDynamic';

const LAYOUT =
  'export default function Layout({ children }) { return children; }';

describe('layoutMayMakeStatic', () => {
  it.each([
    ['no dynamic', LAYOUT],
    ["const dynamic = 'auto'", `export const dynamic = 'auto';\n${LAYOUT}`],
    [
      "const dynamic = 'force-dynamic', without a semicolon",
      `export const dynamic = "force-dynamic"\n\n${LAYOUT}`,
    ],
    [
      "const dynamic = 'force-dynamic' before a comment",
      `export const dynamic = 'force-dynamic' // the locale is in a cookie\n${LAYOUT}`,
    ],
    [
      'next/dynamic imported and called',
      `import dynamic from 'next/dynamic';\nconst Chart = dynamic(() => import('./Chart'));\nconst Map = dynamic<Props>(() => import('./Map'));\n${LAYOUT}`,
    ],
    [
      'dynamic in a module path',
      `import Chart from '@/charts/dynamic-chart';\nimport "./dynamic/styles";\n${LAYOUT}`,
    ],
    [
      'an escape of no letter of dynamic',
      `const space = '\\u00a0';\n${LAYOUT}`,
    ],
    [
      'a code point escape that starts like a letter of dynamic',
      `const fa = '\\u{0641}';\n${LAYOUT}`,
    ],
  ])('is false with %s', (_name, code) => {
    expect(layoutMayMakeStatic(code)).toBe(false);
  });

  it.each([
    [
      "const dynamic = 'force-static'",
      "export const dynamic = 'force-static';",
    ],
    ["const dynamic = 'error'", "export const dynamic = 'error'"],
    ['a template literal', 'export const dynamic = `auto`;'],
    ['a variable', 'export const dynamic = mode;'],
    ["let dynamic = 'auto'", "export let dynamic = 'auto';"],
    ['an expression', "export const dynamic = 'auto' + suffix;"],
    [
      'an expression on the next line',
      "export const dynamic = 'auto'\n+ suffix",
    ],
    [
      'an expression after a comment',
      "export const dynamic = 'auto' // ;\n+ suffix",
    ],
    [
      'a second declarator',
      "export const revalidate = 0, dynamic = 'force-static';",
    ],
    [
      'an export of a local',
      "const dynamic = 'force-static';\nexport { dynamic };",
    ],
    [
      'an export as dynamic',
      "const mode = 'force-static';\nexport { mode as dynamic };",
    ],
    ['a re-export', "export { dynamic } from './config';"],
    ['export *', "export * from './config';"],
    [
      'export * after a comment',
      "export /* shared config */ * from './config';",
    ],
    [
      'export * after a line comment',
      "export // shared config\n* from './config';",
    ],
    ...['\r', '\u2028', '\u2029'].map((end) => [
      `export * after a line comment ending in ${JSON.stringify(end)}`,
      `export // shared config${end}* from './config';`,
    ]),
    ['module.exports', "module.exports = require('./config.cjs');"],
    ['a function', 'export function dynamic() {}'],
    [
      'an export of next/dynamic',
      "import dynamic from 'next/dynamic';\nexport { dynamic };",
    ],
    [
      'a dynamic export beside a module path containing dynamic',
      "export { mode as 'dynamic' } from './dynamic-config';",
    ],
    ['an escaped identifier', "export const dyn\\u0061mic = 'force-static';"],
    ['a code point escape', 'export const \\u{64}ynamic = mode;'],
  ])('is true with %s', (_name, code) => {
    expect(layoutMayMakeStatic(`${code}\n${LAYOUT}`)).toBe(true);
  });

  it('reads a long run of comment markers after export in linear time', () => {
    const code = `export /*${'*//*'.repeat(100_000)}`;
    const start = performance.now();
    expect(layoutMayMakeStatic(code)).toBe(false);
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});
describe('mayRenderStatically', () => {
  let root: string;
  let appDir: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-next-layouts-'));
    appDir = path.join(root, 'app');
    fs.mkdirSync(appDir);
  });
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  const FORCE_STATIC = "export const dynamic = 'force-static';";
  const EXTENSIONS = ['tsx', 'ts', 'jsx', 'js'];

  const write = (files: Record<string, string>, directory = appDir) => {
    for (const [file, code] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(directory, file)), {
        recursive: true,
      });
      fs.writeFileSync(path.join(directory, file), code);
    }
  };
  const staticPages = (pages: string[], pageExtensions = EXTENSIONS) => {
    const staticRoutes = findStaticRoutes({ appDir, pageExtensions });
    return pages.filter((page) => mayRenderStatically(staticRoutes, page));
  };

  it.each<
    [
      name: string,
      files: Record<string, string>,
      pages: string[],
      expected: string[],
    ]
  >([
    ['no segment file', {}, ['app/page', 'app/orders/page'], []],
    [
      'pages and layouts that leave pages dynamic',
      {
        'layout.tsx': LAYOUT,
        'orders/page.tsx': "export const dynamic = 'force-dynamic';",
        'orders/@stats/default.jsx': LAYOUT,
      },
      ['app/page', 'app/orders/page', 'app/orders/@stats/page'],
      [],
    ],
    [
      'force-static in the root layout',
      { 'layout.tsx': FORCE_STATIC },
      ['app/page', 'app/orders/page', 'app/(shop)/cart/page'],
      ['app/page', 'app/orders/page', 'app/(shop)/cart/page'],
    ],
    [
      'force-static in a layout of another branch',
      { 'cart/layout.tsx': FORCE_STATIC },
      ['app/page', 'app/cart/page', 'app/cart/items/page', 'app/orders/page'],
      ['app/cart/page', 'app/cart/items/page'],
    ],
    [
      'force-static in a page, beside a slot page at its URL',
      { 'cart/page.tsx': FORCE_STATIC },
      ['app/cart/page', 'app/cart/@panel/page', 'app/orders/page'],
      ['app/cart/page', 'app/cart/@panel/page'],
    ],
    [
      'force-static in a page above other pages',
      { 'page.tsx': FORCE_STATIC, 'cart/[id]/page.tsx': FORCE_STATIC },
      [
        'app/page',
        'app/@panel/page',
        'app/@panel/[[...rest]]/page',
        'app/orders/page',
        'app/cart/[id]/page',
        'app/cart/new/page',
        'app/cart/[id]/items/page',
      ],
      [
        'app/page',
        'app/@panel/page',
        'app/@panel/[[...rest]]/page',
        'app/cart/[id]/page',
        'app/cart/new/page',
      ],
    ],
    [
      'force-static in a template',
      { 'cart/template.tsx': FORCE_STATIC },
      ['app/cart/page', 'app/page'],
      ['app/cart/page'],
    ],
    [
      'force-static in the default of a parallel slot',
      { 'orders/@extra/default.jsx': FORCE_STATIC },
      [
        'app/orders/page',
        'app/@main/orders/page',
        'app/orders/list/page',
        'app/cart/page',
      ],
      ['app/orders/page', 'app/@main/orders/page', 'app/orders/list/page'],
    ],
    [
      'force-static in the children fallback beside a named-slot page',
      { 'dash/default.tsx': FORCE_STATIC },
      ['app/dash/@panel/settings/page', 'app/page'],
      ['app/dash/@panel/settings/page'],
    ],
    [
      'force-static in a catch-all fallback of a slot',
      { '@panel/[...rest]/page.tsx': FORCE_STATIC },
      ['app/page', 'app/orders/page', 'app/orders/list/page'],
      ['app/orders/page', 'app/orders/list/page'],
    ],
    [
      'force-static in an optional catch-all default of a slot',
      { 'shop/@panel/[[...rest]]/default.jsx': FORCE_STATIC },
      ['app/shop/page', 'app/shop/cart/page', 'app/page'],
      ['app/shop/page', 'app/shop/cart/page'],
    ],
    [
      'a layout that forwards its config',
      {
        'orders/layout.tsx': "export { dynamic } from './config';",
        'cart/layout.tsx': "export /* c */ * from './config';",
      },
      ['app/orders/page', 'app/cart/page', 'app/page'],
      ['app/orders/page', 'app/cart/page'],
    ],
    [
      'force-static under a dynamic segment',
      { 'orders/[id]/layout.tsx': FORCE_STATIC },
      ['app/orders/page', 'app/orders/new/page', 'app/orders/[id]/edit/page'],
      ['app/orders/new/page', 'app/orders/[id]/edit/page'],
    ],
    [
      'force-static under a page with a catch-all',
      { 'docs/guide/layout.tsx': FORCE_STATIC },
      ['app/[...slug]/page', 'app/docs/page'],
      ['app/[...slug]/page'],
    ],
    [
      'force-static in a route group',
      { '(shop)/cart/layout.tsx': FORCE_STATIC },
      ['app/(shop)/cart/page', 'app/cart/list/page', 'app/(shop)/orders/page'],
      ['app/(shop)/cart/page', 'app/cart/list/page'],
    ],
    [
      'force-static in the route an intercepting route shows',
      { 'photo/[id]/layout.tsx': FORCE_STATIC },
      ['app/feed/@modal/(.)photo/[id]/page', 'app/photo/[id]/page'],
      ['app/photo/[id]/page'],
    ],
    [
      'force-static in a private folder',
      { 'orders/_lib/page.tsx': FORCE_STATIC },
      ['app/orders/page'],
      [],
    ],
    [
      'force-static in a file that is no segment',
      { 'orders/config.ts': FORCE_STATIC },
      ['app/orders/page'],
      [],
    ],
  ])('reads %s', (_name, files, pages, expected) => {
    write(files);
    expect(staticPages(pages)).toEqual(expected);
  });

  it.each<[pageExtensions: string[], expected: string[]]>([
    [['page.tsx'], ['app/page']],
    [['tsx'], []],
  ])('reads files with the page extensions %j', (pageExtensions, expected) => {
    write({ 'layout.page.tsx': FORCE_STATIC });
    expect(staticPages(['app/page'], pageExtensions)).toEqual(expected);
  });

  it('follows a symlinked slot, and stops at a symlink cycle', () => {
    write({ 'panel/default.tsx': FORCE_STATIC }, root);
    fs.mkdirSync(path.join(appDir, 'orders'));
    fs.symlinkSync(
      path.join(root, 'panel'),
      path.join(appDir, 'orders', '@panel'),
      'junction'
    );
    fs.symlinkSync(appDir, path.join(appDir, 'cart'), 'junction');
    expect(
      staticPages(['app/orders/page', 'app/orders/list/page', 'app/page'])
    ).toEqual(['app/orders/page', 'app/orders/list/page']);
  });

  it('reads no app directory as dynamic', () => {
    expect(
      findStaticRoutes({
        appDir: path.join(appDir, 'missing'),
        pageExtensions: EXTENSIONS,
      })
    ).toEqual([]);
  });
});
