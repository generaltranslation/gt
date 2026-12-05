import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appMayRenderStatically, layoutMayMakeStatic } from '../layoutDynamic';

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
    ['module.exports', "module.exports = require('./config.cjs');"],
    ['a function', 'export function dynamic() {}'],
    [
      'an export of next/dynamic',
      "import dynamic from 'next/dynamic';\nexport { dynamic };",
    ],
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
describe('appMayRenderStatically', () => {
  let appDir: string;
  beforeEach(() => {
    appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-next-layouts-'));
  });
  afterEach(() => {
    fs.rmSync(appDir, { recursive: true, force: true });
  });

  const FORCE_STATIC = "export const dynamic = 'force-static';";
  const EXTENSIONS = ['tsx', 'ts', 'jsx', 'js'];

  it.each<
    [
      name: string,
      files: Record<string, string>,
      pageExtensions: string[],
      expected: boolean,
    ]
  >([
    ['no segment file', {}, EXTENSIONS, false],
    [
      'pages and layouts that leave pages dynamic',
      {
        'layout.tsx': LAYOUT,
        'orders/page.tsx': "export const dynamic = 'force-dynamic';",
        'orders/@stats/default.jsx': LAYOUT,
      },
      EXTENSIONS,
      false,
    ],
    [
      'force-static in the root layout',
      { 'layout.tsx': FORCE_STATIC },
      EXTENSIONS,
      true,
    ],
    [
      'force-static in a page',
      { 'cart/page.tsx': FORCE_STATIC },
      EXTENSIONS,
      true,
    ],
    [
      'force-static in a template',
      { 'cart/template.tsx': FORCE_STATIC },
      EXTENSIONS,
      true,
    ],
    [
      'force-static in a catch-all default of a parallel route',
      { 'shop/@panel/[[...rest]]/default.jsx': FORCE_STATIC },
      EXTENSIONS,
      true,
    ],
    [
      'force-static in a default of the children slot beside a named-slot page',
      {
        '@main/orders/page.jsx': '',
        'orders/@extra/default.jsx': FORCE_STATIC,
      },
      EXTENSIONS,
      true,
    ],
    [
      'force-static in a route group',
      { '(shop)/orders/layout.tsx': FORCE_STATIC },
      EXTENSIONS,
      true,
    ],
    [
      'force-static in a private folder',
      { 'orders/_lib/page.tsx': FORCE_STATIC },
      EXTENSIONS,
      false,
    ],
    [
      'force-static in a file that is no segment',
      { 'orders/config.ts': FORCE_STATIC },
      EXTENSIONS,
      false,
    ],
    [
      'force-static with a configured page extension',
      { 'layout.page.tsx': FORCE_STATIC },
      ['page.tsx'],
      true,
    ],
    [
      'force-static with an extension that is not configured',
      { 'layout.tsx': FORCE_STATIC },
      ['page.tsx'],
      false,
    ],
  ])('reads %s', (_name, files, pageExtensions, expected) => {
    for (const [file, code] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(appDir, file)), { recursive: true });
      fs.writeFileSync(path.join(appDir, file), code);
    }
    expect(appMayRenderStatically({ appDir, pageExtensions })).toBe(expected);
  });

  it('reads no app directory as dynamic', () => {
    expect(
      appMayRenderStatically({
        appDir: path.join(appDir, 'missing'),
        pageExtensions: EXTENSIONS,
      })
    ).toBe(false);
  });
});
