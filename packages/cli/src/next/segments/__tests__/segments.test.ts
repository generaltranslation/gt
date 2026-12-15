import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hashSource } from 'generaltranslation/id';
import * as ts from 'typescript';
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

function compileCommonJS(source: string, target = ts.ScriptTarget.ES2020) {
  return ts.transpileModule(source, {
    fileName: 'widget.tsx',
    compilerOptions: {
      target,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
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

  it('traces each component from the matching import or require target', async () => {
    writeApp({
      'app/page.jsx': `import { Text, Badge } from 'ui';
        const legacy = require('ui');
        export default () => <><Text>Cart</Text><Badge title="Other" />
          <legacy.Text title="Inbox" /><legacy.Badge>Orders</legacy.Badge></>;`,
      'ui/package.json': JSON.stringify({
        exports: { import: './esm.js', require: './common.cjs' },
      }),
      'ui/esm.js':
        "export { T as Text } from 'gt-next'; export const Badge = () => null;",
      'ui/common.cjs':
        "exports.Text = () => null; exports.Badge = require('gt-next').T;",
      'app/b/page.jsx': page('<T>Cart</T><T>Orders</T><T>Private</T>'),
    });
    fs.symlinkSync(path.resolve('ui'), 'node_modules/ui', 'junction');
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.jsx': jsx('Private'),
    });
  });

  it.each(['ESM', 'CommonJS'])(
    'keeps explicit %s components ahead of star exports',
    async (format) => {
      const source = `export * from './forward';
        export const Text = () => null;
        export { Local as Badge } from './local';`;
      writeApp({
        'app/page.jsx': `import { Text, Badge, Caption } from './ui';
          export default () => <><Text title="Inbox" /><Badge>Private</Badge>
            <Caption>Cart</Caption></>;`,
        'app/ui.js': format === 'ESM' ? source : compileCommonJS(source),
        'app/forward.js':
          "export { T as Text, T as Badge, T as Caption } from 'gt-next';",
        'app/local.js': 'export const Local = () => null;',
        'app/b/page.jsx': page('<T>Cart</T><T>Private</T>'),
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.jsx': jsx('Private'),
      });
    }
  );

  it('keeps keys used by conditional workspace imports and requires at the root', async () => {
    writeApp({
      'app/page.tsx': `import { Buy } from 'ui';
        const { Save } = require('ui');
        export default () => <><Buy /><Save /></>;`,
      'app/b/page.tsx': page('<T>Buy</T><T>Save</T><T>Private</T>'),
      'ui/package.json': JSON.stringify({
        exports: {
          'react-server': {
            import: { module: './esm.tsx' },
            require: { production: './cjs.tsx' },
          },
          default: './fallback.ts',
        },
      }),
      'ui/esm.tsx': `'use client'; ${imports} export const Buy = () => <T>Buy</T>`,
      'ui/cjs.tsx': `'use client'; ${imports} export const Save = () => <T>Save</T>`,
      'ui/fallback.ts': 'export {};',
    });
    fs.symlinkSync(path.resolve('ui'), 'node_modules/ui', 'junction');

    const track = vi.fn();
    expect(await extractCatalogs({}, track, vi.fn())).toEqual({
      'app/b/page.tsx': jsx('Private'),
    });
    expect(track).toHaveBeenCalledWith(path.resolve('ui/package.json'));
  });

  it('skips unused react-server exports below a client boundary', async () => {
    writeApp({
      'app/page.tsx': `import { Menu } from './client'; ${page('<Menu />')}`,
      'app/client.ts': "'use client'; export { Menu } from './menu';",
      'app/menu.ts': "export { Menu } from 'ui';",
      'ui/package.json': JSON.stringify({
        exports: { 'react-server': './server.ts', default: './client.tsx' },
      }),
      'ui/server.ts':
        'export const load = locale => import(`./${locale}.json`);',
      'ui/client.tsx': `${imports} export const Menu = () => <T>Menu</T>`,
    });
    fs.symlinkSync(path.resolve('ui'), 'node_modules/ui', 'junction');

    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/page.tsx': jsx('Menu'),
    });
  });

  it.each([
    ['a client outside the default globs', '../ui/label', {}],
    ['an excluded client', '../ui/label', { src: ['**/*.tsx', '!ui/**'] }],
    ['a workspace client', 'ui/label', {}],
  ])('keeps JSX shared with %s at the root', async (_, specifier, config) => {
    writeApp({
      'app/page.tsx': `import { Label } from '${specifier}';
        export default () => <Label />;`,
      'ui/label.tsx': `'use client'; import { T } from 'gt-next';
        export const Label = () => <T>Buy now</T>;`,
      'app/shop/page.tsx': page('<T>Buy now</T><T>Shop only</T>'),
    });
    if (specifier === 'ui/label')
      fs.symlinkSync(path.resolve('ui'), 'node_modules/ui', 'junction');

    const track = vi.fn();
    expect(await extractCatalogs(config, track, vi.fn())).toEqual({
      'app/shop/page.tsx': jsx('Shop only'),
    });
    expect(track).toHaveBeenCalledWith(path.resolve('ui/label.tsx'));
  });

  it('retains translations used by compiled workspace JSX and a re-exported T', async () => {
    writeApp({
      'app/page.tsx': `import { Buy } from 'ui'; import { Cart } from './cart';
        export default () => <><Buy /><Cart /></>;`,
      'app/cart.tsx': `'use client'; import { Text } from 'ui/translations';
        export const Cart = () => <><Text>Cart</Text><span>Private</span></>;`,
      'ui/package.json': JSON.stringify({
        exports: {
          '.': './dist/buy.js',
          './translations': './dist/translations.js',
        },
      }),
      'ui/dist/buy.js': `'use client'; import { T } from 'gt-next';
        import { jsx as _jsx } from 'react/jsx-runtime';
        export const Buy = () => _jsx(T, { children: 'Buy now' });`,
      'ui/dist/translations.js': "export { T as Text } from 'gt-next';",
      'app/b/page.tsx': page('<T>Buy now</T><T>Cart</T><T>Private</T>'),
    });
    fs.symlinkSync(path.resolve('ui'), 'node_modules/ui', 'junction');

    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.tsx': jsx('Private'),
    });
  });

  it.each([false, true])(
    'allows a compiled localized Link with shared JSX present = %s',
    async (shared) => {
      writeApp({
        'app/page.jsx': "export { Widget as default } from '../widget';",
        'widget/index.js': `'use client';
        const jsx_runtime_1 = require('react/jsx-runtime');
        const link_1 = __importDefault(require('gt-next/link'));
        ${shared ? "const GT = __importStar(require('gt-next'));" : ''}
        exports.Widget = () => (0, jsx_runtime_1.jsx)(link_1.default, {
          href: '/b',
          children: ${shared ? "(0, jsx_runtime_1.jsx)(GT.T, { children: 'Buy now' })" : "'View'"}
        });`,
        'app/b/page.tsx': page('<T>Buy now</T><T>Private</T>'),
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.tsx': shared ? jsx('Private') : jsx('Buy now', 'Private'),
      });
    }
  );

  it.each([
    'gt-next',
    'gt-react',
    'gt-react/testing',
    '@generaltranslation/react-core/components',
    '@generaltranslation/react-core/components-rsc',
  ])(
    'traces T from %s alongside entry points without translation components',
    async (source) => {
      writeApp({
        'app/page.js': `'use client';
        const ui = require('${source}');
        wrap(require('gt-next/link'));
        wrap(require('gt-next/server'));
        wrap(require('gt-react/spa'));
        export default () => jsx(ui.T, { children: 'Cart' });`,
        'app/b/page.tsx': page('<T>Cart</T><T>Private</T>'),
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.tsx': jsx('Private'),
      });
    }
  );

  it.each([
    '__importStar',
    'tslib_1.__importStar',
    '_interopRequireWildcard',
    '(0, _interop_require_wildcard._)',
    '__toESM',
  ])(
    'retains a shared label from a compiled namespace import via %s',
    async (wrapper) => {
      writeApp({
        'app/page.jsx': "export { Buy as default } from 'ui';",
        'ui/index.js': `'use client';
        const jsx_runtime_1 = require('react/jsx-runtime');
        const GT = ${wrapper}(require('gt-next'));
        exports.Buy = () => (0, jsx_runtime_1.jsx)(GT.T, { children: 'Buy now' });`,
        'app/b/page.tsx': page('<T>Buy now</T><T>Private</T>'),
      });
      fs.symlinkSync(path.resolve('ui'), 'node_modules/ui', 'junction');
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.tsx': jsx('Private'),
      });
    }
  );

  it.each([
    "import * as UI from './ui'; const { Text } = UI;",
    "import * as UI from './ui'; const alias = UI; const { Text: Caption } = alias; const Text = Caption;",
    "import * as UI from './ui'; const Text = UI?.Text;",
    "import * as GT from 'gt-next'; const { T: Text } = GT;",
    "const { Text } = require('./ui');",
    "const { Text } = await import('./ui');",
  ])('keeps shared JSX when the component comes from %s', async (source) => {
    writeApp({
      'app/page.jsx': `${source}
        export default () => <Text>Cart</Text>;`,
      'app/ui.js': "export { T as Text } from 'gt-next';",
      'app/b/page.tsx': page('<T>Cart</T><T>Private</T>'),
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.tsx': jsx('Private'),
    });
  });

  it.each([
    'export const { T: Text } = GT;',
    'export const Text = GT.T;',
    'const { T: Text } = GT; export { Text };',
  ])('traces the exported binding in %s', async (source) => {
    writeApp({
      'app/page.jsx': `import { Text } from './ui';
        export default () => <Text>Cart</Text>;`,
      'app/ui.js': `import * as GT from 'gt-next'; ${source}`,
      'app/b/page.tsx': page('<T>Cart</T><T>Private</T>'),
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.tsx': jsx('Private'),
    });
  });

  it.each([
    "import('./ui').then(m => m.Card)",
    "import('./ui').then(({ Card }) => Card)",
    "Promise.resolve().then(() => __importStar(require('./ui'))).then(m => m.Card)",
    "import('./ui')",
  ])(
    'allows lazy selection of an unrelated component with %s',
    async (selector) => {
      writeApp({
        'app/page.jsx': `'use client'; import dynamic from 'next/dynamic';
          export default dynamic(() => ${selector});`,
        'app/ui.jsx': `export { T as Text } from 'gt-next'; ${imports}
          export const Card = () => <T>Card</T>;
          export default Card;`,
        'app/b/page.tsx': page('<T>Card</T><T>Private</T>'),
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.tsx': jsx('Private'),
      });
    }
  );

  it.each([
    "import React from 'react'; export default React.lazy(() => import('./card'));",
    "import * as React from 'react'; export default React.lazy(() => import('./card'));",
    "const react_1 = __importDefault(require('react')); exports.Card = react_1.default.lazy(() => import('./card'));",
    "const react_1 = __importDefault(require('react')); exports.Card = react_1.default.lazy(() => Promise.resolve().then(() => __importStar(require('./card'))));",
    "var react_1 = require('react'); exports.Card = react_1.default.lazy(function () { return Promise.resolve().then(function () { return require('./card'); }); });",
  ])(
    'allows a lazy default card with an unrelated named re-export using %s',
    async (source) => {
      writeApp({
        'app/page.jsx': `'use client'; ${source}`,
        'app/card.jsx': `export { T as Text } from 'gt-next'; ${imports}
        export default () => <T>Card</T>;`,
        'app/b/page.tsx': page('<T>Card</T><T>Private</T>'),
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.tsx': jsx('Private'),
      });
    }
  );

  it.each([
    ["export { T as Text } from 'gt-next';", false],
    ["export { T as Text } from 'gt-next';", true],
    ['export const Text = T;', true],
  ] as const)(
    'traces a CommonJS card and its importer with %s (render Text = %s)',
    async (reexport, renderText) => {
      writeApp({
        'app/page.jsx':
          "export { Widget as default } from '../widget/index.cjs';",
        'widget/index.cjs': compileCommonJS(`'use client';
        import React from 'react';
        import { Text } from './card.cjs';
        const Card = React.lazy(() => import('./card.cjs'));
        export function Widget() { return <><Card />${renderText ? '<Text>Buy</Text>' : ''}</>; }`),
        'widget/card.cjs': compileCommonJS(`'use client';
        import { T } from 'gt-next';
        export default function Card() { return <T>Cart</T>; }
        ${reexport}`),
        'app/b/page.jsx': page('<T>Cart</T><T>Buy</T><T>Private</T>'),
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.jsx': renderText ? jsx('Private') : jsx('Buy', 'Private'),
      });
    }
  );

  it.each([
    "export { T as default } from 'gt-next';",
    "import { T } from 'gt-next'; export default T;",
  ])('reports a lazy T at its CommonJS consumer for %s', async (source) => {
    writeApp({
      'app/page.jsx':
        "export { Widget as default } from '../widget/index.cjs';",
      'widget/index.cjs': compileCommonJS(`import React from 'react';
          export const Widget = React.lazy(() => import('./card.cjs'));`),
      'widget/card.cjs': compileCommonJS(source),
      'app/b/page.jsx': page('<T>Cart</T>'),
    });
    await expect(extractCatalogs({}, vi.fn(), vi.fn())).rejects.toThrow(
      'Cannot trace the translation component in widget/index.cjs'
    );
  });

  it.each(['before', 'after'])(
    'follows a CommonJS card declared %s its exported aliases',
    async (order) => {
      const card =
        'export default function Card() { return <Text>Cart</Text>; }';
      const aliases = 'export const Label = GT.T; export const Text = Label;';
      writeApp({
        'app/page.jsx':
          "export { Widget as default } from '../widget/index.cjs';",
        'widget/index.cjs': compileCommonJS(`import React from 'react';
        export const Widget = React.lazy(() => import('./card.cjs'));`),
        'widget/card.cjs': compileCommonJS(`import * as GT from 'gt-next';
        ${order === 'before' ? card : aliases}
        ${order === 'before' ? aliases : card}`),
        'app/b/page.jsx': page('<T>Cart</T><T>Private</T>'),
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.jsx': jsx('Private'),
      });
    }
  );

  it.each([
    'exports.Text',
    "exports?.['Text']",
    'module?.exports?.Text',
    "module?.['exports']?.['Text']",
  ])(
    'follows chained CommonJS getters and assignments from %s through a cycle',
    async (read) => {
      writeApp({
        'app/page.jsx': "export { default } from '../widget/card.cjs';",
        'widget/card.cjs': `const GT = require('gt-next');
        const { jsx } = require('react/jsx-runtime');
        exports.Other = 'span';
        exports.default = () => [jsx(${read}, { children: 'Cart' }),
          jsx(exports.Other, { children: 'Private' })];
        Object.defineProperty(exports, 'Text', { get: () => exports.Caption });
        exports.Label = GT.T;
        exports.Caption = module.exports.Label;
        exports.Label = exports.Caption;`,
        'app/b/page.jsx': page('<T>Cart</T><T>Private</T>'),
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.jsx': jsx('Private'),
      });
    }
  );

  it.each([
    'Object.defineProperty(exports, key, { get: () => GT.T });',
    "Object.defineProperty(other, 'Text', { get: () => GT.T });",
    "Object.defineProperty(module[exports], 'Text', { get: () => GT.T });",
    "Object.defineProperty(exports, 'Text', { get: () => GT.T, ...options });",
    "const Object = other; Object.defineProperty(exports, 'Text', { get: () => GT.T });",
    "const exports = other; Object.defineProperty(exports, 'Text', { get: () => GT.T });",
  ])(
    'rejects a getter without a static CommonJS export in %s',
    async (source) => {
      writeApp({
        'app/page.jsx': "export { default } from '../widget/card.cjs';",
        'widget/card.cjs': `const GT = require('gt-next'); ${source}`,
        'app/b/page.jsx': page('<T>Cart</T>'),
      });
      await expect(extractCatalogs({}, vi.fn(), vi.fn())).rejects.toThrow(
        'Cannot trace the translation component in widget/card.cjs'
      );
    }
  );

  it.each(['Promise', 'React'])(
    'does not assume a compiled lazy import selects the default when %s is shadowed',
    async (shadowed) => {
      writeApp({
        'app/page.jsx': `import React from 'react';
          export default function Page(${shadowed}) {
            return React.lazy(() => Promise.resolve().then(() => __importStar(require('./card'))));
          }`,
        'app/card.jsx':
          "export { T as Text } from 'gt-next'; export default () => null;",
        'app/b/page.tsx': page('<T>Private</T>'),
      });
      await expect(extractCatalogs({}, vi.fn(), vi.fn())).rejects.toThrow(
        'Cannot trace the translation component in app/page.jsx'
      );
    }
  );

  it.each([
    "import * as UI from './ui'; const { [key]: Label } = UI;",
    "import dynamic from 'next/dynamic'; const Label = dynamic(() => import('./ui').then(m => m.Text));",
    "import dynamic from 'next/dynamic'; const Label = dynamic(() => import('./ui'));",
    "import React from 'react'; const Label = React.lazy(() => import('./ui'));",
    "const react_1 = __importDefault(require('react')); const Label = react_1.default.lazy(() => Promise.resolve().then(() => __importStar(require('./ui'))));",
  ])(
    'reports a translation component that escapes static analysis in %s',
    async (source) => {
      writeApp({
        'app/page.jsx': `${source}
        export default () => <Label>Cart</Label>;`,
        'app/ui.js': "export { T as Text, T as default } from 'gt-next';",
        'app/b/page.tsx': page('<T>Cart</T>'),
      });
      await expect(extractCatalogs({}, vi.fn(), vi.fn())).rejects.toThrow(
        'Cannot trace the translation component in app/page.jsx'
      );
    }
  );

  it('follows component aliases through a cycle without charging a shadowed label to the root', async () => {
    writeApp({
      'app/page.tsx': `import * as UI from './ui';
        function Preview(UI) { return <UI.Caption>Private</UI.Caption>; }
        export default () => <UI.Caption>{'Cart'}</UI.Caption>;`,
      'app/ui.ts': "export * from './alias';",
      'app/alias.ts':
        "export * from './ui'; import { T as Label } from 'gt-next'; export { Label as Caption };",
      'app/b/page.tsx': page('<T>Cart</T><T>Private</T>'),
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.tsx': jsx('Private'),
    });
  });

  it('uses the compiler hash for compiled JSX and keeps other contexts separate', async () => {
    const open = (context: string) =>
      hashSource({ source: 'Open', dataFormat: 'JSX', context });
    writeApp({
      'app/page.jsx': `const GT = require('gt-next');
        import { jsx } from 'react/jsx-runtime';
        export default () => jsx(GT.T, { _hash: '${open('door')}', children: 'Open' });`,
      'app/b/page.tsx': page(
        '<T context="door">Open</T><T context="file">Open</T>'
      ),
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.tsx': [open('file')],
    });
  });

  it.each([
    "jsx(T, { children: 'First', ...props })",
    "jsx(T, { children: props.label }, 'react-key')",
  ])(
    'names the compiled module when the child cannot be proven for %s',
    async (call) => {
      writeApp({
        'app/page.jsx': "export { Label as default } from '../ui/dist/label';",
        'ui/dist/label.js': `import { T } from 'gt-next';
        import { jsx } from 'react/jsx-runtime';
        export const Label = props => ${call};`,
        'app/b/page.tsx': page('<T>First</T><T>Second</T>'),
      });
      await expect(extractCatalogs({}, vi.fn(), vi.fn())).rejects.toThrow(
        'Cannot trace the translation component in ui/dist/label.js at line 3'
      );
    }
  );

  it('recognizes a callback with only a plural and preserves its branch text', async () => {
    const books = '`${plural({ count }, { one: "One book", other: "Books" })}`';
    const cars = '`${plural({ count }, { one: "One car", other: "Cars" })}`';
    const direct = (template: string) =>
      `import { msg, plural } from 'gt-next'; ${page(`{msg${template}}`)}`;
    writeApp({
      'app/cart/page.tsx': `import { Cart } from '../../components/cart'; ${page('<Cart />')}`,
      'components/cart.tsx': `'use client';
        import { useGT, plural } from 'gt-next';
        const labels = [t => t${books}];
        export function Cart() {
          const t = useGT();
          return labels.map(label => label(t));
        }`,
      'app/books/page.tsx': direct(books),
      'app/cars/page.tsx': direct(cars),
    });

    const pluralHash = (one: string, other: string) =>
      hashSource({
        source: [['count', 'plural', { one, other }]],
        dataFormat: 'MESSAGE_TREE',
      });
    const bookHash = pluralHash('One book', 'Books');
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/cart/page.tsx': [bookHash],
      'app/books/page.tsx': [bookHash],
      'app/cars/page.tsx': [pluralHash('One car', 'Cars')],
    });
  });

  it('keeps identical text with distinct contexts separate unless the caller is unknown', async () => {
    const open = (context: string) =>
      `import { msg } from 'gt-next'; ${page(`{msg({ context: '${context}' })\`Open\`}`)}`;
    writeApp({
      'app/account/page.tsx': open('account state'),
      'app/package/page.tsx': open('open a package'),
      'app/named/page.tsx': `import { Named } from '../../components/named'; ${page('<Named />')}`,
      'components/named.tsx': `'use client';
        import { useGT } from 'gt-next';
        function label(t) { return t\`Open\`; }
        export function Named() {
          const t = useGT();
          return label(t({ context: 'account state' }));
        }`,
      'app/array/page.tsx': `import { List } from '../../components/list'; ${page('<List />')}`,
      'components/list.tsx': `'use client';
        import { useGT } from 'gt-next';
        const labels = [t => t\`Open\`];
        export function List() {
          const t = useGT();
          return [t({ context: 'open a package' })\`Open\`,
            ...labels.map(label => label(t({ context: 'account state' })))];
        }`,
    });
    const hash = (context: string) =>
      hashSource({ source: 'Open', dataFormat: 'MESSAGE_TREE', context });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/account/page.tsx': [hash('account state')],
      'app/package/page.tsx': [hash('open a package')],
      'app/named/page.tsx': [hash('account state')],
      'app/array/page.tsx': [
        hash('account state'),
        hash('open a package'),
      ].sort(),
    });
  });

  it.each([
    "import * as GT from 'gt-next'; GT.msg('Orders delivered');",
    "import * as GT from 'gt-next'; GT?.msg?.('Orders delivered');",
    "const { msg: label } = require('gt-next'); label(`Orders delivered`);",
    "const gt = require('gt-next'); (0, gt.msg)('Orders delivered');",
    "import { useMessages } from 'gt-next'; const m = useMessages(); m('Orders delivered');",
    "import * as GT from 'gt-next'; GT.useMessages()('Orders delivered');",
    "import * as GT from 'gt-next'; GT.msg('Orders delivered' as const);",
    "import { useMessages } from 'gt-next'; const text = 'Orders delivered' as const; const m = useMessages(); m(text);",
  ])('retains only the plain message for %s', async (source) => {
    writeApp({
      'app/page.tsx': `'use client'; ${source} export default () => null;`,
      'app/b/page.jsx': `import { msg } from 'gt-next';
        ${page('{msg`Orders delivered`}{msg({ context: "other" })`Orders delivered`}')}`,
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.jsx': [
        hashSource({
          source: 'Orders delivered',
          context: 'other',
          dataFormat: 'MESSAGE_TREE',
        }),
      ],
    });
  });

  it('follows named and star re-exports of msg through a cycle while respecting explicit overrides', async () => {
    writeApp({
      'app/page.tsx': `import { label } from './public';
        import { label as other } from './override';
        export default () => [label('Account'), other('Private')];`,
      'app/public.ts': "export * from './labels';",
      'app/labels.ts':
        "export * from './public'; export { msg as label } from 'gt-next';",
      'app/override.ts':
        "export * from './public'; export { label } from './local';",
      'app/local.ts': 'export const label = (text: string) => text;',
      'app/b/page.tsx': `import { msg } from 'gt-next';
        ${page('{msg`Account`}{msg`Private`}')}`,
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.tsx': [
        hashSource({ source: 'Private', dataFormat: 'MESSAGE_TREE' }),
      ],
    });
  });

  it.each(['local', 'imported'])(
    'retains messages when the renderer is passed to a helper (%s)',
    async (location) => {
      const helper = "function label(m) { return m('Preferences'); }";
      writeApp({
        'app/page.jsx': `'use client'; import { useMessages } from 'gt-next';
        ${location === 'local' ? helper : "import { label } from './helper';"}
        function other(m) { return m('Private'); }
        export default function Home() {
          const m = useMessages();
          return [label(m), other(text => text)];
        }`,
        'app/helper.js': `export ${helper}`,
        'app/b/page.jsx': `import { msg } from 'gt-next';
        ${page('{msg`Preferences`}{msg`Private`}')}`,
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.jsx': [
          hashSource({ source: 'Private', dataFormat: 'MESSAGE_TREE' }),
        ],
      });
    }
  );

  it.each([
    "import * as helpers from './labels'; helpers.label(0, m);",
    "import { label } from './labels'; const show = label; show(0, m);",
    "import { label } from './labels'; label?.(0, m);",
    "import * as helpers from './labels'; helpers.label(...[0, m]);",
    "const helpers = require('./labels'); (0, helpers.label)(0, m);",
  ])(
    'follows the imported renderer argument at its actual position in %s',
    async (source) => {
      writeApp({
        'app/page.jsx': `'use client'; import { useMessages } from 'gt-next';
        const m = useMessages(); ${source} export default () => null;`,
        'app/labels.js': "export { item as label } from './item';",
        'app/item.js':
          "export function item(other, m) { return m('Account'); }",
        'app/b/page.jsx': `import { msg } from 'gt-next'; ${page('{msg`Account`}{msg`Private`}')}`,
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.jsx': [
          hashSource({ source: 'Private', dataFormat: 'MESSAGE_TREE' }),
        ],
      });
    }
  );

  it('distinguishes import and require targets when only one forwards a GT helper', async () => {
    writeApp({
      'app/page.jsx': `import { label } from 'ui';
        const other = require('ui');
        export default () => [label('Cart'), other.label('Other')];`,
      'ui/package.json': JSON.stringify({
        exports: { import: './esm.js', require: './common.cjs' },
      }),
      'ui/esm.js': "export { msg as label } from 'gt-next';",
      'ui/common.cjs': 'exports.label = x => x;',
      'app/b/page.jsx': `import { msg } from 'gt-next'; ${page('{msg`Cart`}{msg`Other`}')}`,
    });
    fs.symlinkSync(path.resolve('ui'), 'node_modules/ui', 'junction');
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.jsx': [
        hashSource({ source: 'Other', dataFormat: 'MESSAGE_TREE' }),
      ],
    });
  });

  it.each([
    [
      "import { label } from './labels';",
      "export const label = ({ m }) => m('Cart');",
    ],
    [
      "import * as labels from './labels'; const label = labels.label;",
      "module.exports = { label: ({ m }) => m('Cart') };",
    ],
    [
      "import labels from './labels'; const label = labels.label;",
      "export default { label: ({ m }) => m('Cart') };",
    ],
  ])(
    'tracks a destructured renderer argument through a static export (case %#)',
    async (source, labels) => {
      writeApp({
        'app/page.jsx': `import { useMessages } from 'gt-next'; ${source}
        export default () => label({ m: useMessages() });`,
        'app/labels.js': labels,
        'app/b/page.jsx': `import { msg } from 'gt-next'; ${page('{msg`Cart`}{msg`Private`}')}`,
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.jsx': [
          hashSource({ source: 'Private', dataFormat: 'MESSAGE_TREE' }),
        ],
      });
    }
  );

  it.each([
    ['label({ m })', "export function label({ m }) { return m('Cart'); }"],
    ['label(m)', "export function label(m = x => x) { return m('Cart'); }"],
  ])(
    'follows the renderer through ES5 parameter initialization in %s',
    async (call, helper) => {
      writeApp({
        'app/page.jsx':
          "export {Widget as default} from '../widget/index.cjs';",
        'widget/index.cjs': compileCommonJS(
          `import { label } from './labels.cjs'; import { useMessages } from 'gt-next';
        export function Widget() { const m = useMessages(); return ${call}; }`,
          ts.ScriptTarget.ES5
        ),
        'widget/labels.cjs': compileCommonJS(helper, ts.ScriptTarget.ES5),
        'app/b/page.jsx': `import { msg } from 'gt-next'; ${page('{msg`Cart`}{msg`Private`}')}`,
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.jsx': [
          hashSource({ source: 'Private', dataFormat: 'MESSAGE_TREE' }),
        ],
      });
    }
  );

  it.each([
    [
      "import { labels } from './labels'; labels.label(m);",
      "export const labels = { label(m) { return m('Cart'); } };",
    ],
    [
      "import labels from './labels'; const {label: show} = labels; show(m);",
      "export default { label: m => m('Cart') };",
    ],
    [
      "import { labels } from './labels'; labels.label(m);",
      "export { default as labels } from './inner';",
    ],
    [
      "import labels from './labels'; labels.label(m);",
      "export { default } from './inner';",
    ],
    [
      "const show = require('./labels'); show(m);",
      "module.exports = m => m('Cart');",
    ],
    [
      "const show = require('./labels'); show(m);",
      "module.exports = require('./inner.cjs');",
    ],
    [
      "const labels = require('./labels'); labels.label(m);",
      "exports.item = m => m('Cart'); exports.label = exports.item;",
    ],
    [
      "const labels = require('./labels'); labels.label(m);",
      "module.exports = require('./methods.cjs');",
    ],
  ])(
    'traces a renderer through the selected module value (case %#)',
    async (source, labels) => {
      writeApp({
        'app/page.jsx': `import { useMessages } from 'gt-next'; const m = useMessages(); ${source} export default () => null;`,
        'app/labels.js': labels,
        'app/inner.js':
          "export default { label: m => m('Cart'), other: m => m('Private') };",
        'app/inner.cjs': "module.exports = m => m('Cart');",
        'app/methods.cjs':
          "exports.label = m => m('Cart'); exports.other = m => m('Private');",
        'app/b/page.jsx': `import { msg } from 'gt-next'; ${page('{msg`Cart`}{msg`Private`}')}`,
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.jsx': [
          hashSource({ source: 'Private', dataFormat: 'MESSAGE_TREE' }),
        ],
      });
    }
  );

  it.each([
    "import { useIntl } from './intl';",
    "import { useIntl } from './forward';",
    "const useIntl = require('./intl.cjs');",
    "import { useMessages } from 'gt-next'; const useIntl = () => useMessages();",
    "import { useMessages } from 'gt-next'; function useIntl() { const render = useMessages(); return render; }",
  ])(
    'follows a wrapper that returns a message renderer (case %#)',
    async (source) => {
      writeApp({
        'app/page.jsx': `${source}
        import { useIntl as other } from './other';
        export default function Home() {
          const render = useIntl();
          return [render('Cart'), other()('Private')];
        }`,
        'app/intl.js':
          "import { useMessages as make } from 'gt-next'; export function useIntl(){ return make(); }",
        'app/forward.js': "export { useIntl } from './intl';",
        'app/intl.cjs':
          "const { useMessages } = require('gt-next'); module.exports = () => useMessages();",
        'app/other.js': 'export const useIntl = () => text => text;',
        'app/b/page.jsx': `import { msg } from 'gt-next'; ${page('{msg`Cart`}{msg`Private`}')}`,
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.jsx': [
          hashSource({ source: 'Private', dataFormat: 'MESSAGE_TREE' }),
        ],
      });
    }
  );

  it('keeps each renderer property through object aliases, forwarding and local destructuring', async () => {
    writeApp({
      'app/page.jsx': `import { useMessages } from 'gt-next';
        import { show } from './helper';
        function forward(opts) { const copy = opts; return show(copy); }
        export default function Home() {
          const m = useMessages();
          const props = { first: m, second: m, other: text => text };
          return forward(props);
        }`,
      'app/helper.js': `export function show(props) {
        const { first, second: render, other } = props;
        return [first('Cart'), render('Orders'), other('Private')];
      }`,
      'app/b/page.jsx': `import { msg } from 'gt-next'; ${page('{msg`Cart`}{msg`Orders`}{msg`Private`}')}`,
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.jsx': [
        hashSource({ source: 'Private', dataFormat: 'MESSAGE_TREE' }),
      ],
    });
  });

  it.each(['source', 'compiled'])(
    'tracks a renderer prop through local and imported JSX components (%s)',
    async (format) => {
      const widget = `'use client'; import { useMessages } from 'gt-next';
        import { Label } from './label';
        function Wrapper(props) { return <Label {...props} other={text => text} />; }
        export default function Home() {
          const m = useMessages();
          return <Wrapper render={m} other={m} />;
        }`;
      writeApp({
        'app/page.jsx':
          format === 'compiled' ? compileCommonJS(widget) : widget,
        'app/label.jsx': `export function Label({ render: m, other }) {
          return [m('Account'), other('Private')];
        }`,
        'app/b/page.jsx': `import { msg } from 'gt-next'; ${page('{msg`Account`}{msg`Private`}')}`,
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.jsx': [
          hashSource({ source: 'Private', dataFormat: 'MESSAGE_TREE' }),
        ],
      });
    }
  );

  it.each(['parameter', 'body', 'ES5', 'ES2017', 'ES2020'] as const)(
    'forwards only the remaining renderer props through a JSX spread (%s)',
    async (format) => {
      const wrapper = `import { Label } from './label';
        export function Wrapper(${format === 'body' ? 'all' : '{ removed, ...props }'}) {
          ${format === 'body' ? 'const { removed, ...props } = all;' : ''}
          return <Label {...props} replaced={x => x} />;
        }`;
      writeApp({
        'app/page.jsx': `import { useMessages } from 'gt-next';
          import { Wrapper } from './wrapper';
          export default function Home() {
            const m = useMessages();
            return <Wrapper render={m} removed={m} replaced={m} />;
          }`,
        'app/wrapper.jsx':
          format === 'body' || format === 'parameter'
            ? wrapper
            : compileCommonJS(wrapper, ts.ScriptTarget[format]),
        'app/label.js': `export function Label({render, removed, replaced}) {
          return [render('Cart'), removed?.('Private'), replaced('Other')];
        }`,
        'app/b/page.jsx': `import { msg } from 'gt-next'; ${page('{msg`Cart`}{msg`Private`}{msg`Other`}')}`,
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.jsx': ['Private', 'Other']
          .map((source) => hashSource({ source, dataFormat: 'MESSAGE_TREE' }))
          .sort(),
      });
    }
  );

  it.each([
    [
      "import React from 'react'; const Label = React.memo(({m}) => m('Cart'));",
      '<Label m={m} />',
    ],
    [
      "const local = { Label: ({m}) => m('Cart'), Other: ({m}) => m('Private') };",
      '<local.Label m={m} />',
    ],
    [
      "function Child({children}) {return children('Cart');}",
      '<Child>{m}</Child>',
    ],
    [
      "import {createElement} from 'react'; function Child({children}) {return children('Cart');}",
      'createElement(Child, null, m)',
    ],
    ["import { Label } from './label';", '<Label m={m} />'],
    ["import api from './helpers.cjs';", 'api.item(m)'],
    ["import { show } from './forward';", 'show(m)'],
    ["import { useIntl } from './forward';", "useIntl()('Cart')"],
    ["import { wrapper } from './compiled.cjs';", 'wrapper(m)'],
    ["import api from './object.cjs';", 'api.item(m)'],
    ["import api from './callable.cjs';", 'api.item(m)'],
    ["import api from './callable.cjs';", 'api(m)'],
    ["import { Home as Compiled } from './hook.cjs';", '<Compiled />'],
    [
      "import React from 'react'; const Tile = React.memo(React.forwardRef(({m}, ref) => m('Cart')));",
      '<Tile m={m} />',
    ],
    [
      "const lib = {Tile: ({m}) => m('Cart'), Other: ({m}) => m('Private')}; const { Tile: Label } = lib;",
      '<Label m={m} />',
    ],
  ])('keeps the shared message through %s %s', async (source, expression) => {
    writeApp({
      'app/page.jsx': `import { useMessages } from 'gt-next'; ${source}
        export default function Home() {
          const m = useMessages();
          return ${expression};
        }`,
      'app/label.jsx':
        "import {memo} from 'react'; export const Label = memo(({m}) => m('Cart'));",
      'app/helpers.cjs': `const {useMessages} = require('gt-next');
        exports.item = m => m('Cart');
        exports.show = exports.item;
        exports.useIntl = () => useMessages();`,
      'app/forward.js': `import api from './helpers.cjs';
        export const show = api.show;
        export const useIntl = api.useIntl;`,
      'app/object.cjs':
        "module.exports = {}; module.exports.item = m => m('Cart');",
      'app/callable.cjs':
        "module.exports = m => m('Cart'); module.exports.item = m => m('Cart');",
      'app/hook.cjs': compileCommonJS(
        "import {useMessages} from 'gt-next'; export const useLabels = () => useMessages(); export const Home = () => useLabels()('Cart');"
      ),
      'app/compiled.cjs': compileCommonJS(
        "export const item = m => m('Cart'); export const wrapper = m => item(m);"
      ),
      'app/b/page.jsx': `import { msg } from 'gt-next'; ${page('{msg`Cart`}{msg`Private`}')}`,
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.jsx': [
        hashSource({ source: 'Private', dataFormat: 'MESSAGE_TREE' }),
      ],
    });
  });

  it('tracks a local props object between assignment and replacement', async () => {
    writeApp({
      'app/page.jsx': `import { useMessages } from 'gt-next';
        function Before({m}) { return m('Before'); }
        function Label({m}) { return m('Cart'); }
        function After({m}) { return m('After'); }
        function Wrapper(rest) {
          const props = {m: x => x};
          const before = <Before {...props} />;
          Object.assign(props, rest);
          rest.disable && (props.m = x => x);
          const label = <Label {...props} />;
          Object.assign(props, { m: x => x });
          return <>{before}{label}<After {...props}/></>;
        }
        export default () => <Wrapper m={useMessages()} />;`,
      'app/b/page.jsx': `import {msg} from 'gt-next'; ${page('{msg`Cart`}{msg`Before`}{msg`After`}')}`,
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.jsx': ['Before', 'After']
        .map((source) => hashSource({ source, dataFormat: 'MESSAGE_TREE' }))
        .sort(),
    });
  });

  it('ignores overridden children and local functions shadowing React and Object helpers', async () => {
    writeApp({
      'app/page.jsx': `import {useMessages} from 'gt-next';
        const React = {memo: () => () => null};
        const Object = {assign: () => ({children: x => x})};
        const Local = React.memo(({m}) => m('Private'));
        function Child({children}) { return children('Private'); }
        export default function Home() {
          const m = useMessages();
          return <><Local m={m}/><Child {...Object.assign({}, {children:m})}/>
            <Child children={m}>{x => x}</Child>{m('Cart')}</>;
        }`,
      'app/b/page.jsx': `import { msg } from 'gt-next'; ${page('{msg`Cart`}{msg`Private`}')}`,
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.jsx': [
        hashSource({ source: 'Private', dataFormat: 'MESSAGE_TREE' }),
      ],
    });
  });

  it('uses the production target selected by the route graph for renderer arguments', async () => {
    writeApp({
      'app/page.jsx': `'use client'; import { useMessages } from 'gt-next';
        import { label } from 'ui'; export default () => label(useMessages());`,
      'ui/package.json': JSON.stringify({
        exports: { production: './production.js', default: './other.js' },
      }),
      'ui/production.js': "export const label = m => m('Cart');",
      'ui/other.js': "export const label = m => m('Other');",
      'app/b/page.jsx': `import { msg } from 'gt-next'; ${page('{msg`Cart`}{msg`Other`}')}`,
    });
    fs.symlinkSync(path.resolve('ui'), 'node_modules/ui', 'junction');
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.jsx': [
        hashSource({ source: 'Other', dataFormat: 'MESSAGE_TREE' }),
      ],
    });
  });

  it('follows a renderer through an alias and recursive calls, but not through a shadowed argument', async () => {
    writeApp({
      'app/page.tsx': `import { useMessages } from 'gt-next';
        function label(m, done) { return done ? m('Account') : via(m); }
        const show = label;
        function via(m) { return show(m, true); }
        function other(m) { return m('Private'); }
        export default () => [via(useMessages()), other(text => text)];`,
      'app/b/page.tsx': `import { msg } from 'gt-next';
        ${page('{msg`Account`}{msg`Private`}')}`,
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.tsx': [
        hashSource({ source: 'Private', dataFormat: 'MESSAGE_TREE' }),
      ],
    });
  });

  it.each([
    "export { useGT, msg as label } from 'gt-next';",
    "import * as GT from 'gt-next'; export const { useGT, msg: label } = GT;",
    compileCommonJS(
      "export { useGT, msg as label } from 'gt-next';",
      ts.ScriptTarget.ES5
    ),
  ])(
    'recovers ES5 tags from re-exported hooks and message helpers (case %#)',
    async (barrel) => {
      writeApp({
        'app/page.jsx':
          "export { Widget as default } from '../widget/index.cjs';",
        'widget/index.cjs': compileCommonJS(
          `import { useGT, label } from './messages';
        export function Widget() {
          const t = useGT();
          return [t\`Account\`, label\`Preferences\`];
        }`,
          ts.ScriptTarget.ES5
        ),
        'widget/messages.js': barrel,
        'app/b/page.jsx': `import { msg } from 'gt-next';
        ${page('{msg`Account`}{msg`Preferences`}{msg`Private`}')}`,
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.jsx': [
          hashSource({ source: 'Private', dataFormat: 'MESSAGE_TREE' }),
        ],
      });
    }
  );

  it('keeps ES5 templates shared through a component prop and a destructured callback', async () => {
    writeApp({
      'app/page.jsx':
        "export { Widget as default } from '../widget/index.cjs';",
      'widget/index.cjs': compileCommonJS(
        `'use client';
        import { useGT } from 'gt-next';
        function Label({ t }) { return t\`Account\`; }
        const button = ({ translate: t }) => t({ context: 'button' })\`Open\`;
        export function Widget() {
          const t = useGT();
          return [<Label t={t} />, button({ translate: t })];
        }`,
        ts.ScriptTarget.ES5
      ),
      'app/b/page.jsx': `import { msg } from 'gt-next';
        ${page('{msg`Account`}{msg({context:"button"})`Open`}{msg({context:"status"})`Open`}')}`,
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.jsx': [
        hashSource({
          source: 'Open',
          context: 'status',
          dataFormat: 'MESSAGE_TREE',
        }),
      ],
    });
  });

  it('retains messages from TypeScript ES5 tag calls with their context and named values', async () => {
    writeApp({
      'app/page.jsx':
        "export { Widget as default } from '../widget/index.cjs';",
      'widget/index.cjs': compileCommonJS(
        `'use client';
        import { useGT, msg, useMessages } from 'gt-next';
        export function Widget({ name }) {
          const t = useGT();
          const show = useMessages();
          const button = t({context:'button'});
          const labels = [t => t({context:'heading'})\`Open\`];
          return [labels[0](t), t\`Shipped orders\`, show(msg\`Orders delivered\`), t\`Hi \${{name}}\`, button\`Open\`];
        }`,
        ts.ScriptTarget.ES5
      ),
      'app/b/page.jsx': `import { msg } from 'gt-next'; const name='Alex', user='Sam';
        ${page('{msg`Shipped orders`}{msg`Orders delivered`}{msg`Hi ${{name}}`}{msg`Hi ${{user}}`}{msg({context:"button"})`Open`}{msg({context:"heading"})`Open`}{msg({context:"status"})`Open`}')}`,
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.jsx': [
        hashSource({ source: ['Hi ', ['user']], dataFormat: 'MESSAGE_TREE' }),
        hashSource({
          source: 'Open',
          context: 'status',
          dataFormat: 'MESSAGE_TREE',
        }),
      ].sort(),
    });
  });

  it('keeps a precomputed lookup by hash without broadening the message context', async () => {
    const open = (context: string) =>
      hashSource({ source: 'Open', dataFormat: 'MESSAGE_TREE', context });
    writeApp({
      'app/page.jsx': `'use client'; const { useGT } = require('gt-next');
        export default function Home() {
          const t = useGT();
          return t({ $_hash: '${open('button')}', $_tree: 'Open', context: 'button' });
        }`,
      'app/b/page.jsx': `import { msg } from 'gt-next';
        ${page('{msg({context:"button"})`Open`}{msg({context:"status"})`Open`}')}`,
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.jsx': [open('status')],
    });
  });

  it('skips an omitted ES5 tag only when its default is known to be a local function', async () => {
    writeApp({
      'app/page.jsx':
        "export { Widget as default } from '../widget/index.cjs';",
      'widget/index.cjs': compileCommonJS(
        `import { useGT } from 'gt-next';
        const fallback = strings => strings[0];
        function local(t = fallback) { return t\`Private\`; }
        function mixed(t = fallback) { return t\`Shared\`; }
        function WidgetLabel(t = useGT()) { return t\`Hook\`; }
        export function Widget({ choice }) {
          function unknown(t = choice) { return t\`Unknown\`; }
          return [local(), mixed(), mixed(useGT()), WidgetLabel(), unknown()];
        }`,
        ts.ScriptTarget.ES5
      ),
      'app/b/page.jsx': `import { msg } from 'gt-next';
        ${page('{msg`Shared`}{msg`Private`}{msg`Hook`}{msg`Unknown`}')}`,
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.jsx': [
        hashSource({ source: 'Private', dataFormat: 'MESSAGE_TREE' }),
      ],
    });
  });

  it('distinguishes ES5 parameter defaults from reassignment', async () => {
    writeApp({
      'app/page.jsx':
        "export { Widget as default } from '../widget/index.cjs';",
      'widget/index.cjs': compileCommonJS(
        `import { useGT } from 'gt-next';
        const fallback = strings => strings[0];
        function label(t = fallback) { return t\`Shared\`; }
        function changed(t = fallback) { t = fallback; return t\`Private\`; }
        function replaced(t) { if (t !== void 0) { t = fallback; } return t\`Other\`; }
        export function Widget() {
          const t = useGT();
          return [label(t), changed(t), replaced(t)];
        }`,
        ts.ScriptTarget.ES5
      ),
      'app/b/page.jsx': `import { msg } from 'gt-next'; ${page('{msg`Shared`}{msg`Private`}{msg`Other`}')}`,
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.jsx': [
        hashSource({ source: 'Private', dataFormat: 'MESSAGE_TREE' }),
        hashSource({ source: 'Other', dataFormat: 'MESSAGE_TREE' }),
      ].sort(),
    });
  });

  it.each(['tag', 'css', 'alias'])(
    'distinguishes an ES5 translator from a local tag called through %s',
    async (name) => {
      writeApp({
        'app/page.jsx':
          "export { Widget as default } from '../widget/index.cjs';",
        'widget/index.cjs': compileCommonJS(
          `import { useGT } from 'gt-next';
        const labels = [t => t\`Shared\`];
        function helper(tag) { const css = tag, alias = css; return ${name}\`Private\`; }
        export function Widget() { return [labels[0](useGT()), helper(x => x[0])]; }`,
          ts.ScriptTarget.ES5
        ),
        'app/b/page.jsx': `import { msg } from 'gt-next'; ${page('{msg`Shared`}{msg`Private`}')}`,
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.jsx': [
          hashSource({ source: 'Private', dataFormat: 'MESSAGE_TREE' }),
        ],
      });
    }
  );

  it('ignores shadowed and unrelated message calls and compiled tags', async () => {
    writeApp({
      'app/page.jsx': `import * as GT from 'gt-next';
        import { msg } from './foreign';
        import '../widget';
        export default (GT) => [GT.msg('Private'), msg('Private')];`,
      'app/foreign.js': 'export const msg = value => value;',
      'widget/index.js': compileCommonJS(
        'const t = strings => strings[0]; export const label = t`Private`;',
        ts.ScriptTarget.ES5
      ),
      'app/b/page.jsx': `import { msg } from 'gt-next'; ${page('{msg`Private`}')}`,
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.jsx': [
        hashSource({ source: 'Private', dataFormat: 'MESSAGE_TREE' }),
      ],
    });
  });

  it('retains matching messages at the root for indirect translation tags', async () => {
    writeApp({
      'app/page.tsx': `function helper(t) { return t\`Helper\`; }
      const title = ({ t }) => t\`Title\`;
      export default function Home({ translate, deps }) {
        const t = translate ?? sourceGT;
        return [t\`Phone\`, deps.translate\`Review\`, helper(deps.translate), title({ t })];
      }`,
      'app/details/page.tsx': `import { msg } from 'gt-next';
        ${page('{msg`Phone`}{msg`Review`}{msg`Helper`}{msg`Title`}<T>Details</T>')}`,
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/details/page.tsx': jsx('Details'),
    });
  });

  it('keeps indirect greetings and plurals available when a callback cannot be read statically', async () => {
    const direct = [
      '{msg`Hi ${name}`}',
      '{msg`Your ${plural({ count }, { one: "book", other: "books" })}`}',
      '{msg`Bye ${name}`}',
      '{msg`Hi ${name}${name}`}',
    ].join('');
    writeApp({
      'app/page.jsx': `'use client';
        import { useGT, plural } from 'gt-next';
        const branches = { one: 'book', other: 'books' };
        const labels = [
          (t, name) => t\`Hi \${name}\`,
          (t, count) => t\`Your \${plural({ count }, branches)}\`,
        ];
        export default function Home() {
          const t = useGT();
          return [labels[0](t, 'Alex'), labels[1](t, 2)];
        }`,
      'app/b/page.jsx': `import { msg, plural } from 'gt-next';
        const name = 'Alex', count = 2;
        ${page(direct)}`,
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.jsx': [
        hashSource({ source: ['Bye ', ['_gt_1']], dataFormat: 'MESSAGE_TREE' }),
        hashSource({
          source: ['Hi ', ['_gt_1'], ['_gt_2']],
          dataFormat: 'MESSAGE_TREE',
        }),
      ].sort(),
    });
  });

  it('uses the exact context of a configured tag through a local alias', async () => {
    writeApp({
      'app/a/page.jsx': `import { Button } from './button'; ${page('<Button />')}`,
      'app/a/button.jsx': `'use client';
        import { useGT } from 'gt-next';
        export function Button() {
          const t = useGT();
          const a = t({ context: 'A' });
          const alias = a;
          return alias\`Open\`;
        }`,
      'app/b/page.jsx': `import { msg } from 'gt-next'; ${page('{msg({ context: "B" })`Open`}')}`,
    });
    const hash = (context: string) =>
      hashSource({ source: 'Open', dataFormat: 'MESSAGE_TREE', context });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/a/page.jsx': [hash('A')],
      'app/b/page.jsx': [hash('B')],
    });
  });

  it('preserves variable names and ignores unrelated package tag patterns', async () => {
    writeApp({
      'node_modules/tools/index.js': '',
      'app/page.jsx': `'use client';
        import styled, { css, sql } from 'tools';
        import { useGT } from 'gt-next';
        import * as labels from 'ui/labels';
        const label = (t, name) => t\`Hello \${{ name }}\`;
        const unrelated = x => [styled.div\`Bye \${x}\`, css\`Bye \${x}\`, sql\`Bye \${x}\`];
        export default function Home({ name }) {
          return [label(useGT(), 'Alex'), labels.t\`Local \${name}\`];
        }`,
      'ui/labels.js': "export { msg as t } from 'gt-next';",
      'app/b/page.jsx': `import { msg } from 'gt-next';
        const name = 'Alex', other = 'Chris';
        ${page('{msg`Hello ${{ name }}`}{msg`Hello ${{ other }}`}{msg`Local ${name}`}{msg`Bye ${name}`}')}`,
    });
    fs.symlinkSync(path.resolve('ui'), 'node_modules/ui', 'junction');
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.jsx': [
        hashSource({
          source: ['Hello ', ['other']],
          dataFormat: 'MESSAGE_TREE',
        }),
        hashSource({ source: ['Bye ', ['_gt_1']], dataFormat: 'MESSAGE_TREE' }),
      ].sort(),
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

  it('names a reachable file that could not be parsed', async () => {
    writeApp({
      'app/page.tsx': `import '../ui/broken'; ${page('<T>Home</T>')}`,
      'ui/broken.tsx': 'const name = ;',
    });
    await expect(extractCatalogs({}, vi.fn(), vi.fn())).rejects.toThrow(
      /Cannot parse ui\/broken\.tsx/
    );
  });

  it('fails the build if extraction skips a message with dynamic context', async () => {
    writeApp({
      'app/page.tsx': `import { useGT, plural } from 'gt-next';
        ${page('<Label />')}
        function Label({ context, count }) {
          const t = useGT();
          return t({ context })\`\${plural({ count }, { one: 'One book', other: 'Books' })}\`;
        }`,
    });
    await expect(extractCatalogs({}, vi.fn(), vi.fn())).rejects.toThrow(
      /GTSegment extraction was incomplete.*page\.tsx/s
    );
  });

  it('keeps derived text and inline parts in skipped callbacks without treating values as text', async () => {
    const direct = [
      '{msg`Signed in as Admin`}',
      '{msg`Signed in as Guest`}',
      '{msg`Hello there, ${name}`}',
      '{msg`Signed in as ${name}`}',
      '{msg`Hello ${name}`}',
      '{msg`Your account`}',
    ].join('');
    writeApp({
      'app/page.jsx': `'use client';
        import { useGT, part, derive } from 'gt-next';
        const labels = [
          (t, role) => t\`Signed in as \${derive(role)}\`,
          (t, name) => t\`Hello \${part\`there, \${name}\`}\`,
        ];
        export default function Home() {
          const t = useGT();
          return [labels[0](t, 'Admin'), labels[1](t, 'Alex')];
        }`,
      'app/b/page.jsx': `import { msg } from 'gt-next';
        const name = 'Alex';
        ${page(direct)}`,
    });
    expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
      'app/b/page.jsx': [
        hashSource({
          source: ['Signed in as ', ['_gt_1']],
          dataFormat: 'MESSAGE_TREE',
        }),
        hashSource({
          source: ['Hello ', ['_gt_1']],
          dataFormat: 'MESSAGE_TREE',
        }),
        hashSource({ source: 'Your account', dataFormat: 'MESSAGE_TREE' }),
      ].sort(),
    });
  });

  it.each([
    "import { part as fragment, derive as choose } from 'gt-next';",
    "import * as GT from 'gt-next'; const fragment = GT.part, choose = GT.derive;",
    "import * as GT from 'gt-next'; const { part: fragment, derive: choose } = GT;",
    "import * as GT from 'gt-next'; const { part, derive } = GT; const fragment = part, choose = derive;",
    "const { part: fragment, derive: choose } = __importStar(require('gt-next'));",
    "const { part: fragment, derive: choose } = await import('gt-next');",
    "const GT = require('gt-next'); const fragment = (0, GT.part), choose = (0, GT.derive);",
  ])(
    'preserves surrounding text in a nested part using %s',
    async (helpers) => {
      writeApp({
        'app/page.jsx': `import { useGT } from 'gt-next';
        ${helpers}
        const labels = [(t, role, name) => {
          const greeting = fragment\`Hello \${name} (\${choose(role)})\`;
          return t\`\${fragment\`\${greeting}!\`}\`;
        }];
        export default function Home() {
          return labels[0](useGT(), 'Admin', 'Alex');
        }`,
        'app/b/page.jsx': `import { msg } from 'gt-next';
        const name = 'Alex';
        ${page('{msg`Hello ${name} (Admin)!`}{msg`Hello ${name} ()!`}{msg`Hello ${name} (Admin)`}')}`,
      });
      expect(await extractCatalogs({}, vi.fn(), vi.fn())).toEqual({
        'app/b/page.jsx': [
          hashSource({
            source: ['Hello ', ['_gt_1'], ' (Admin)'],
            dataFormat: 'MESSAGE_TREE',
          }),
        ],
      });
    }
  );

  it('rejects imports it cannot trace instead of emitting an incomplete catalog', async () => {
    writeApp({
      'app/page.tsx': `const load = name => import(name); ${page('<T>Home</T>')}`,
    });
    await expect(extractCatalogs({}, vi.fn(), vi.fn())).rejects.toThrow(
      /dynamic import.*page\.tsx/
    );
  });
});
