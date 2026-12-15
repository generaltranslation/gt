import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hashSource } from 'generaltranslation/id';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { extractCatalogs } from '../catalogs.js';
import { bindRoute } from '../route.js';

const imports = "import { GTSegment, T } from 'gt-next';";
const marker = '<GTSegment experimentalScope="route" />';

describe('bindRoute', () => {
  const file = 'app/(shop)/[item]/page.tsx';

  it('binds the outer server return through an alias and preserves the key', () => {
    const source = `import { GTSegment as Scope } from 'gt-next';
      export default async function Page() {
        function Item() { return <span />; }
        return <Scope key="shop" experimentalScope="route"><Item /></Scope>;
      }`;
    expect(bindRoute(file, source)).toBe(
      source.replace('"route"', `{"${file}"}`)
    );
  });

  it.each([
    'const Page = () => SEGMENT; export default Page;',
    'function Page() { return SEGMENT; } export default Page;',
  ])('binds the static scope of a local export in %s', (declaration) => {
    const source =
      imports +
      declaration.replace(
        'SEGMENT',
        "<GTSegment experimentalScope={'route'} />"
      );
    const warn = vi.fn();
    expect(bindRoute(file, source, warn)).toBe(
      source.replace("'route'", JSON.stringify(file))
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['client entry', `'use client'; ${imports} export default () => ${marker}`],
    ['nested element', `${imports} export default () => <div>${marker}</div>`],
    ['conditional', `${imports} export default () => ok ? ${marker} : null`],
    [
      'early return',
      `${imports} export default function Page() { if (!ok) return null; return ${marker}; }`,
    ],
    [
      'spread',
      `${imports} export default () => <GTSegment experimentalScope="route" {...props} />`,
    ],
    [
      'reassigned function',
      `${imports} function Page() { return ${marker}; } Page = Other; export default Page;`,
    ],
  ])('warns once and inherits translations for a %s', (_, source) => {
    const warn = vi.fn();
    expect(bindRoute(file, source, warn)).toBe(source);
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(file));
  });

  it('does not bind a route scope in the root layout', () => {
    const source = `${imports} export default () => ${marker}`;
    const warn = vi.fn();
    expect(bindRoute('src/app/layout.tsx', source, warn)).toBe(source);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('src/app/layout.tsx')
    );
  });

  it.each([
    [
      'shadowed import',
      `${imports} export default ({ GTSegment }) => ${marker}`,
    ],
    [
      'other package',
      `import { GTSegment } from 'ui'; export default () => ${marker}`,
    ],
    [
      'intrinsic element',
      `import { GTSegment as tag } from 'gt-next'; export default () => <tag experimentalScope="route" />`,
    ],
    [
      'root',
      `${imports} export default () => <GTSegment experimentalScope="root" />`,
    ],
  ])('skips %s without a warning', (_, source) => {
    const warn = vi.fn();
    expect(bindRoute(file, source, warn)).toBe(source);
    expect(warn).not.toHaveBeenCalled();
  });
});

function writeApp(files: Record<string, string>) {
  const cwd = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-segments-'));
  onTestFinished(() => {
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  process.chdir(dir);
  for (const [name, source] of Object.entries({
    'node_modules/gt-next/index.js': '',
    ...files,
  })) {
    fs.mkdirSync(path.dirname(name), { recursive: true });
    fs.writeFileSync(name, source);
  }
}

function page(children: string) {
  return `${imports} export default () => <GTSegment experimentalScope="route">${children}</GTSegment>`;
}

function jsx(...labels: string[]) {
  return labels
    .map((source) => hashSource({ source, dataFormat: 'JSX' }))
    .sort();
}

describe('extractCatalogs', () => {
  it('inherits layout and loading messages while keeping shared keys in both sibling pages', async () => {
    writeApp({
      'tsconfig.json': JSON.stringify({
        compilerOptions: { paths: { '@/*': ['./components/*'] } },
      }),
      'app/layout.tsx': `${imports} export default ({ children }) =>
        <GTSegment experimentalScope="root"><T>Home</T>{children}</GTSegment>`,
      'app/shop/layout.tsx': `${imports} export default ({ children }) =>
        <GTSegment experimentalScope="route"><T>Shop</T>{children}</GTSegment>`,
      'app/shop/[item]/loading.tsx': `${imports} export default () => <T>Loading</T>`,
      'app/shop/[item]/page.tsx': `${imports} export default async function Page() {
        const { Price } = await import('@/details');
        return <GTSegment experimentalScope="route"><T>Shop</T><T>Save</T><Price /></GTSegment>;
      }`,
      'components/details.ts':
        "export { type User } from './types'; export { Price } from './price';",
      'components/price.tsx': `import './details';
        import type { Item } from './types';
        import { T } from 'gt-next';
        export const Price = () => <T>Price</T>;`,
      'app/shop/search/page.tsx': `${imports} const Search = () =>
        <GTSegment experimentalScope={'route'}><T>Home</T><T>Save</T><T>Search</T></GTSegment>;
        export default Search;`,
    });

    const track = vi.fn();
    const trackDir = vi.fn();
    expect(await extractCatalogs({}, track, trackDir)).toEqual({
      'app/shop/layout.tsx': jsx('Shop', 'Loading'),
      'app/shop/[item]/page.tsx': jsx('Save', 'Price'),
      'app/shop/search/page.tsx': jsx('Save', 'Search'),
    });
    expect(trackDir).toHaveBeenCalledWith(path.resolve('app'));
    expect(track).toHaveBeenCalledWith(path.resolve('components/price.tsx'));
  });

  it('keeps both react-server and browser workspace exports in the layout catalog', async () => {
    writeApp({
      'app/shop/layout.tsx': `import { Menu } from 'ui'; ${imports}
        export default ({ children }) => <GTSegment experimentalScope="route"><Menu />{children}</GTSegment>`,
      'app/shop/page.tsx': `import { Button } from '../../components/ui/button'; ${page('<Button /><T>Shop</T>')}`,
      'components/ui/package.json': JSON.stringify({
        name: 'ui',
        exports: {
          'react-server': './server.ts',
          browser: './browser.tsx',
          default: './browser.tsx',
        },
      }),
      'components/ui/server.ts': "export { Button as Menu } from './button';",
      'components/ui/button.tsx': `'use client'; ${imports} export const Button = () => <T>Back</T>`,
      'components/ui/browser.tsx': `${imports} export const Menu = () => <T>Menu</T>`,
    });
    fs.symlinkSync(
      path.resolve('components/ui'),
      'node_modules/ui',
      'junction'
    );

    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/shop/layout.tsx': jsx('Back', 'Menu'),
      'app/shop/page.tsx': jsx('Shop'),
    });
  });

  it('matches a callback tag to a message extracted in a different module', async () => {
    writeApp({
      'app/cart/page.tsx': `import { Actions } from '../../components/actions'; ${page('<Actions />')}`,
      'components/actions.tsx': `'use client';
        import { useGT } from 'gt-next';
        const labels = [t => t\`Checkout\`];
        export function Actions() {
          const t = useGT();
          return labels.map(label => label(t));
        }`,
      'components/messages.ts': `import { msg } from 'gt-next';
        export const checkout = msg\`Checkout\`;
        export const cancel = msg\`Cancel\`;`,
    });

    const config = { src: ['components/messages.ts'] };
    expect(await extractCatalogs(config, vi.fn(), vi.fn())).toEqual({
      'app/cart/page.tsx': [
        hashSource({ source: 'Checkout', dataFormat: 'MESSAGE_TREE' }),
      ],
    });
  });

  it('rejects imports it cannot trace instead of emitting an incomplete catalog', async () => {
    writeApp({
      'app/page.tsx': `const load = name => import(name); ${page('<T>Home</T>')}`,
    });
    await expect(extractCatalogs({}, vi.fn(), vi.fn())).rejects.toThrow(
      /dynamic import.*page\.tsx/
    );
  });
});
