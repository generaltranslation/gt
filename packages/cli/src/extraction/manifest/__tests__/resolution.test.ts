import {
  mkdirSync,
  realpathSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { hashSource } from 'generaltranslation/id';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GT_PARSING_FLAGS_DEFAULT } from '../../../config/defaults.js';
import { extractSites } from '../sites.js';

let root: string;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'gt-resolution-')));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function write(name: string, source: string) {
  const file = join(root, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, source);
  return file;
}

function scan(...files: string[]) {
  return extractSites(
    files,
    { conditionNames: ['import', 'default'] },
    GT_PARSING_FLAGS_DEFAULT
  );
}

describe('manifest resolution', () => {
  it('resolves renamed JSX and template imports through a workspace package without treating other exports as GT', async () => {
    write(
      'node_modules/widgets/package.json',
      JSON.stringify({ name: 'widgets', exports: { '.': './index.js' } })
    );
    const entry = write(
      'node_modules/widgets/index.js',
      "export { default as Copy, translate } from './local'; export const Other = () => null;"
    );
    const local = write(
      'node_modules/widgets/local.js',
      "import { T as Text } from 'gt-react'; export default Text; export { t as translate } from 'gt-i18n';"
    );
    const source =
      "import { Copy, translate as render, Other } from 'widgets'; const ui = <><Copy>Open</Copy><Other>Ignored</Other></>; render`Close`;";
    const caller = write('app.tsx', source);
    const results = await scan(local, caller, entry);
    expect(results.get(local)?.diagnostics).toEqual([]);
    const result = results.get(caller);
    expect(result?.diagnostics).toEqual([]);
    expect(
      result?.sites.map(({ start, end, hashes }) => [
        source.slice(start, end),
        hashes,
      ])
    ).toEqual([
      [
        '<Copy>Open</Copy>',
        [hashSource({ dataFormat: 'JSX', source: 'Open' })],
      ],
      [
        'render`Close`',
        [hashSource({ dataFormat: 'MESSAGE_TREE', source: 'Close' })],
      ],
    ]);
  });

  it.each([
    "import * as ui from './barrel'; ui[key]`Hidden`;",
    "(await import('./barrel')).label`Hidden`;",
    "require('./barrel').label`Hidden`;",
  ])(
    'does not let one named import hide an opaque consumer %s of the same re-export',
    async (opaque) => {
      const barrel = write(
        'barrel.js',
        "export { t as label } from 'gt-i18n';"
      );
      const caller = write(
        'caller.js',
        "import { label } from './barrel'; label`Known`;"
      );
      const other = write('other.js', opaque);
      const result = await scan(caller, barrel, other);
      expect(result.get(other)?.diagnostics.map((d) => d.code)).toContain(
        'unresolved-consumer'
      );
      expect(result.get(barrel)?.diagnostics.map(({ code }) => code)).toEqual([
        'unresolved-export',
      ]);
      expect(result.get(caller)?.sites.map(({ hashes }) => hashes)).toEqual([
        [hashSource({ dataFormat: 'MESSAGE_TREE', source: 'Known' })],
      ]);
    }
  );

  it('keeps diagnostics for unconsumed exports and opaque GT imports', async () => {
    const barrel = write(
      'barrel.js',
      "export { t, msg } from 'gt-i18n'; export * from 'gt-react';"
    );
    const caller = write(
      'caller.js',
      "import { t } from './barrel'; t`Known`;"
    );
    const result = await scan(caller, barrel);
    expect(result.get(caller)?.diagnostics).toEqual([]);
    expect(
      result
        .get(barrel)
        ?.diagnostics.map(({ code }) => code)
        .sort()
    ).toEqual(['extraction-warning', 'unresolved-export']);
  });

  it('diagnoses unsupported renamed tags and TypeScript assertions without guessing a hash', async () => {
    const source =
      "import { tx as render } from 'gt-next/server'; render`First`; function f(t: unknown) { return (t as any)`Second`; }";
    const file = write('input.ts', source);
    const result = (await scan(file)).get(file);
    expect(result?.sites).toEqual([]);
    expect(
      result?.diagnostics.map(({ start, end }) => source.slice(start, end))
    ).toEqual(['render`First`', '(t as any)`Second`']);
  });

  it.each([
    "import('./labels').then(({ label: show, text = show(t) }) => text)",
    "(await import('./labels').then(({label}) => label))(t)",
    "(await import('./labels')).label(t)",
    '(await import(`./labels/${variant}.js`)).label(t)',
  ])(
    'anchors %s to the helper, even when the helper is scanned first',
    async (expression) => {
      const source = 'export function label(t) { return t`Print`; }';
      const helper = write('labels/index.js', source);
      const caller = write(
        'caller.js',
        `import { useGT } from 'gt-next'; const t = useGT(); ${expression};`
      );
      const results = await scan(helper, caller);
      expect(results.get(caller)).toEqual({ diagnostics: [], sites: [] });
      expect(results.get(helper)).toEqual({
        diagnostics: [],
        sites: [
          {
            start: source.indexOf('t`'),
            end: source.indexOf(';'),
            kind: 'direct',
            hashes: [
              hashSource({ dataFormat: 'MESSAGE_TREE', source: 'Print' }),
            ],
          },
        ],
      });
    }
  );

  it('reports an unbounded tag when the glob could load an unselected module', async () => {
    const helper = write(
      'labels/one.js',
      'export function label(t){ return t`One`; }'
    );
    write('labels/two.js', 'export function label(t){ return t`Two`; }');
    const caller = write(
      'caller.js',
      "import { useGT } from 'gt-next'; const t = useGT(); (await import(`./labels/${variant}.js`)).label(t);"
    );
    const results = await scan(caller, helper);
    expect(results.get(caller)?.diagnostics.map(({ code }) => code)).toContain(
      'extraction-warning'
    );
    expect(results.get(helper)?.diagnostics.map(({ code }) => code)).toEqual([
      'unresolved-reader',
    ]);
    expect(results.get(helper)?.sites).toEqual([]);
  });

  it('does not guess hashes from parameter names, shadowed imports, or cyclic re-exports', async () => {
    const a = write('a.js', "export { t } from './b';");
    const b = write('b.js', "export { t } from './a';");
    const source =
      "import { t } from './a'; t`Unknown`; function f(t){return t`Shadow`}; css`color:red`;";
    const caller = write('caller.js', source);
    const result = (await scan(caller, a, b)).get(caller);
    expect(result?.sites).toEqual([]);
    expect(
      result?.diagnostics.map(({ code, start, end }) => [
        code,
        source.slice(start, end),
      ])
    ).toEqual([
      ['unresolved-reader', 't`Unknown`'],
      ['unresolved-reader', 't`Shadow`'],
    ]);
  });

  it('keeps both the JSX namespace reader and the named reader of a renamed component', async () => {
    const barrel = write('ui.js', "export {T as Label} from 'gt-next';");
    const source =
      "import * as UI from './ui'; const a = <p><UI.Label>Archive</UI.Label></p>; function other(UI) { return <UI.Label>Shadow</UI.Label>; }";
    const home = write('home.jsx', source);
    const other = write(
      'other.jsx',
      "import {Label} from './ui'; const b = <Label>Archive</Label>;"
    );
    const results = await scan(home, barrel, other);
    const hash = hashSource({ dataFormat: 'JSX', source: 'Archive' });
    for (const file of [home, other]) {
      expect(results.get(file)).toMatchObject({
        diagnostics: [],
        sites: [{ kind: 'direct', hashes: [hash] }],
      });
    }
    const site = results.get(home)?.sites[0];
    expect(source.slice(site?.start, site?.end)).toBe(
      '<UI.Label>Archive</UI.Label>'
    );
    expect(results.get(barrel)?.diagnostics).toEqual([]);
  });

  it('tracks a renamed client tag through a verified npm alias even if the server reads the same hash', async () => {
    write(
      'package.json',
      JSON.stringify({ dependencies: { '@local/i18n': 'npm:gt-next@12' } })
    );
    write(
      'node_modules/@local/i18n/package.json',
      JSON.stringify({ name: 'gt-next', main: 'index.js' })
    );
    write('node_modules/@local/i18n/index.js', '');
    const client = write(
      'client.js',
      "import { useGT } from '@local/i18n'; const t = useGT(); const label=t; label`Sunflower`;"
    );
    const server = write(
      'server.js',
      "import { getGT } from 'gt-next/server'; const t = await getGT(); t`Sunflower`;"
    );
    write('app/package.json', JSON.stringify({ type: 'module' }));
    const nested = write(
      'app/client.js',
      "import {useGT} from '@local/i18n';const t=useGT();const label=t;label`Sunflower`;"
    );
    expect(
      (await scan(nested)).get(nested)?.sites.map((s) => s.hashes)
    ).toEqual([
      [hashSource({ dataFormat: 'MESSAGE_TREE', source: 'Sunflower' })],
    ]);
    const results = await scan(client, server);
    const hash = hashSource({
      dataFormat: 'MESSAGE_TREE',
      source: 'Sunflower',
    });
    for (const file of [client, server]) {
      expect(results.get(file)).toMatchObject({
        diagnostics: [],
        sites: [{ kind: 'direct', hashes: [hash] }],
      });
    }
    write(
      'node_modules/@local/i18n/package.json',
      JSON.stringify({ name: 'other' })
    );
    expect((await scan(client)).get(client)).toMatchObject({
      sites: [],
      diagnostics: [
        { code: 'unresolved-package-alias' },
        { code: 'unresolved-import' },
        { code: 'unresolved-reader' },
      ],
    });
  });

  it('tracks a namespace hook independently of a named hook and a server reader of the same hash', async () => {
    const barrel = write('barrel.js', "export {useGT} from 'gt-next';");
    const client = write(
      'client.js',
      "import {useGT} from './barrel'; import * as ui from './barrel'; const t = useGT(); t`Poppy`; {const t = ui.useGT(); t`Sunflower`;}"
    );
    const server = write(
      'server.js',
      "import {getGT} from 'gt-next/server'; const t = await getGT(); t`Sunflower`;"
    );
    const results = await scan(barrel, client, server);
    const hashes = ['Poppy', 'Sunflower'].map((source) =>
      hashSource({ dataFormat: 'MESSAGE_TREE', source })
    );
    expect(results.get(client)).toMatchObject({
      diagnostics: [],
      sites: hashes.map((hash) => ({ kind: 'direct', hashes: [hash] })),
    });
    expect(results.get(server)).toMatchObject({
      diagnostics: [],
      sites: [{ kind: 'direct', hashes: [hashes[1]] }],
    });
    expect(results.get(barrel)?.diagnostics).toEqual([]);
    write(
      'client.js',
      "import {useGT} from './barrel'; import * as ui from './barrel'; const t = useGT(), b = ui[key](), c = ui[other](); [t`Poppy`, b`Sunflower`, c`Hidden`];"
    );
    expect(
      (await scan(barrel, client)).get(client)?.diagnostics.map((d) => d.code)
    ).toEqual([
      'unresolved-consumer',
      'unresolved-consumer',
      'unresolved-reader',
      'unresolved-reader',
    ]);
  });
});

it.each([
  [
    "export * as UI from './components';",
    "import {UI} from './library';",
    'UI',
  ],
  [
    "import * as all from './components'; export {all as UI};",
    "import {UI} from './library';",
    'UI',
  ],
  [
    "export * as UI from './components';",
    "import * as lib from './library';",
    'lib.UI',
  ],
])(
  'follows a namespace re-export through %s with %s',
  async (forward, imports, object) => {
    const components = write(
      'components.js',
      "export {T as Label, useGT} from 'gt-next';"
    );
    const library = write('library.js', forward);
    const home = write(
      'home.jsx',
      imports +
        'const t = ' +
        object +
        '.useGT(); t`Sunflower`; <' +
        object +
        '.Label>Archive</' +
        object +
        '.Label>;'
    );
    const named = write(
      'other.jsx',
      "import {Label,useGT} from './components'; const t=useGT(); t`Poppy`; <Label>Archive</Label>;"
    );
    const result = await scan(home, named, library, components);
    expect([...result.values()].flatMap((r) => r.diagnostics)).toEqual([]);
    expect(result.get(home)?.sites.map((s) => s.hashes)).toEqual([
      [hashSource({ dataFormat: 'MESSAGE_TREE', source: 'Sunflower' })],
      [hashSource({ dataFormat: 'JSX', source: 'Archive' })],
    ]);
  }
);

it('diagnoses a hook import from an unselected barrel', async () => {
  write('shared.js', "export {useGT} from 'gt-next';");
  const client = write(
    'app/client.js',
    "import {useGT} from '../shared'; const t=useGT();const label=t; label`Sunflower`;"
  );
  expect((await scan(client)).get(client)).toMatchObject({
    sites: [],
    diagnostics: [{ code: 'unresolved-import' }, { code: 'unresolved-reader' }],
  });
});

it.each([
  [
    'const {useGT}=require(`gt-next`); const t=useGT();const label=t;',
    'extraction-warning',
  ],
  [
    'const ui=require(`./barrel`); const t=ui.useGT();const label=t;',
    'unresolved-consumer',
  ],
])('diagnoses static template require sources in %s', async (setup, code) => {
  const barrel = write('barrel.js', "export {useGT} from 'gt-next';");
  const client = write('client.js', setup + 'label`Sunflower`;');
  const other = write(
    'other.js',
    "import {useGT} from './barrel'; const t=useGT(); t`Poppy`;"
  );
  expect(
    (await scan(client, other, barrel))
      .get(client)
      ?.diagnostics.map((d) => d.code)
  ).toContain(code);
});

it('diagnoses a locally bound tag from a renamed external hook even without any GT identifiers', async () => {
  write('shared.js', "export {useGT as useWords} from 'gt-next';");
  const client = write(
    'app/client.js',
    "import {useWords} from '../shared'; const label=useWords(); label`Sunflower`;"
  );
  expect((await scan(client)).get(client)).toMatchObject({
    sites: [],
    diagnostics: [{ code: 'unresolved-reader' }],
  });
});

it.each(["'gt-' + 'next'", 'pkg'])(
  'rejects an unresolved require(%s) without executing the argument',
  async (argument) => {
    const file = write(
      'view.js',
      'const {useGT} = require(' +
        argument +
        '); const t=useGT();const label=t;label`Sunflower`;'
    );
    expect(
      (await scan(file)).get(file)?.diagnostics.map((d) => d.code)
    ).toContain('unresolved-module');
  }
);

it('keeps a computed lazy consumer diagnostic even with an eager named import', async () => {
  const barrel = write(
    'barrels/labels.js',
    "export { T as Label } from 'gt-react';"
  );
  const eager = write(
    'eager.jsx',
    "import {Label} from './barrels/labels'; <Label>Open</Label>;"
  );
  const lazy = write(
    'lazy.jsx',
    'const {Label} = await import(`./barrels/${variant}.js`); <Label>Open</Label>;'
  );
  const result = await scan(barrel, eager, lazy);
  expect(result.get(eager)?.sites).toHaveLength(1);
  expect(result.get(lazy)?.diagnostics).toContainEqual(
    expect.objectContaining({ code: 'unresolved-consumer' })
  );
});

it.each(["'gt-next'", '`gt-next`', "'gt-' + 'next'", 'pkg'])(
  'reports opaque renamed readers from import(%s)',
  async (source) => {
    const file = write(
      'lazy.tsx',
      'const {T:Label}=await import(' + source + '); <Label>Save</Label>;'
    );
    const result = (await scan(file)).get(file);
    expect(result?.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'unresolved-consumer' })
    );
  }
);

it.each([true, false])(
  'propagates opaque consumers through namespace barrels (lazy first: %s)',
  async (lazyFirst) => {
    const leaf = write('ui.ts', "export {T as Label} from 'gt-react';");
    const barrel = write('index.ts', "export * as UI from './ui';");
    const eager = write(
      'eager.tsx',
      "import {UI} from './index'; <UI.Label>Save</UI.Label>;"
    );
    const lazy = write(
      'lazy.tsx',
      "const {UI}=await import('./index'); <UI.Label>Save</UI.Label>;"
    );
    const files = [leaf, barrel, eager, lazy];
    const result = await scan(...(lazyFirst ? files.reverse() : files));
    expect(result.get(eager)?.sites).toHaveLength(1);
    expect(result.get(lazy)?.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'unresolved-consumer' })
    );
    expect(result.get(leaf)?.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'unresolved-export' })
    );
  }
);
