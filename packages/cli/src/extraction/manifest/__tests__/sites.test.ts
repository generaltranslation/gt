import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashSource } from 'generaltranslation/id';
import { GT_PARSING_FLAGS_DEFAULT } from '../../../config/defaults.js';
import { extractSites } from '../sites.js';

let dir: string;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'gt-sites-')));
  write(
    'tsconfig.json',
    JSON.stringify({ compilerOptions: { strict: true, jsx: 'preserve' } })
  );
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function write(name: string, source: string) {
  const file = join(dir, name);
  writeFileSync(file, source);
  return file;
}

function scan(...files: string[]) {
  return extractSites(files, { conditionNames: [] }, GT_PARSING_FLAGS_DEFAULT);
}

function tree(source: string, context?: string) {
  return hashSource({ dataFormat: 'MESSAGE_TREE', source, context });
}

describe('extractSites', () => {
  it('keeps duplicate expression spans, JSX child syntax and every derived context', async () => {
    const expression = `<Text context={derive(verb ? 'action' : 'noun')}>Book</Text>`;
    const source = `import { T as Text, derive } from 'gt-next';
      export const content = <>📕${expression}{${expression}}</>;`;
    const file = write('view.tsx', source);
    const sites = (await scan(file)).get(file);
    const hashes = ['action', 'noun']
      .map((context) =>
        hashSource({ dataFormat: 'JSX', source: 'Book', context })
      )
      .sort();
    const expected = (start: number) => ({
      start,
      end: start + expression.length,
      kind: 'direct',
      hashes,
    });
    expect(sites).toEqual({
      diagnostics: [],
      sites: [
        { ...expected(source.indexOf(expression)), jsxChild: true },
        expected(source.lastIndexOf(expression)),
      ],
    });
  });

  it('expands a finite imported type and keeps configured message metadata', async () => {
    const type = write('role.ts', "export type Role = 'editor' | 'owner';");
    const expression =
      't({ context: "heading", maxChars: 20, requiresReview: true })`Hello ${derive(role)}`';
    const source = `import type { Role } from './role';
      import { t, derive } from 'gt-node';
      declare const role: Role;
      ${expression};`;
    const file = write('greeting.ts', source);
    const start = source.indexOf(expression);
    expect((await scan(file, type)).get(file)).toEqual({
      diagnostics: [],
      sites: [
        {
          start,
          end: start + expression.length,
          kind: 'direct',
          hashes: ['editor', 'owner']
            .map((role) =>
              hashSource({
                dataFormat: 'MESSAGE_TREE',
                source: `Hello ${role}`,
                context: 'heading',
                maxChars: 20,
                requiresReview: true,
              })
            )
            .sort(),
        },
      ],
    });
  });

  it('joins configured callers at the original helper expression through a renamed barrel', async () => {
    const code = 'export function render(t) { return t`Save`; }';
    const helper = write('label.js', code);
    const barrel = write(
      'index.js',
      "export { render as label } from './label';"
    );
    const makeCaller = (name: string) =>
      write(
        name + '.js',
        `import { useGT } from 'gt-next';
      import { label } from './index';
      const t = useGT();
      label(t({ context: '${name}' }));`
      );
    const a = makeCaller('menu');
    const b = makeCaller('button');
    const results = await scan(helper, barrel, a, b);
    expect([...results.keys()]).toEqual([helper, barrel, a, b]);
    const start = code.indexOf('t`Save`');
    expect(results.get(helper)).toEqual({
      diagnostics: [],
      sites: [
        {
          start,
          end: start + 't`Save`'.length,
          kind: 'direct',
          hashes: [tree('Save', 'menu'), tree('Save', 'button')].sort(),
        },
      ],
    });
    expect(results.get(a)).toEqual({ sites: [], diagnostics: [] });
    expect(results.get(b)).toEqual({ sites: [], diagnostics: [] });
  });

  it('distinguishes direct tags from both deferred forms even when hashes coincide', async () => {
    const source =
      "import { t, msg as note } from 'gt-i18n'; t`Help`; note`Help`; note('Help');";
    const file = write('mixed.mjs', source);
    const result = (await scan(file)).get(file);
    expect(result?.diagnostics).toEqual([]);
    expect(
      result?.sites.map(({ start, end, kind, hashes }) => [
        source.slice(start, end),
        kind,
        hashes,
      ])
    ).toEqual([
      ['t`Help`', 'direct', [tree('Help')]],
      ['note`Help`', 'deferred', [tree('Help')]],
      ["note('Help')", 'deferred', [tree('Help')]],
    ]);
  });

  it('keeps known sites next to unresolved expressions, parse errors, and missing files', async () => {
    const source =
      "import { t } from 'gt-i18n'; t`Ready`; t({context: dynamic})`Open`;";
    const file = write('partial.ts', source);
    const broken = write('broken.ts', 'export const = ;');
    const missing = join(dir, 'missing.ts');
    const results = await scan(file, broken, missing);
    expect(
      results.get(file)?.sites.map(({ kind, hashes }) => [kind, hashes])
    ).toEqual([
      ['direct', [tree('Ready')]],
      ['unknown', []],
    ]);
    expect(results.get(file)?.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'unresolved-reader',
        start: source.indexOf('t({'),
        end: source.length - 1,
      })
    );
    expect(results.get(broken)?.diagnostics.map((d) => d.code)).toEqual([
      'parse-error',
    ]);
    expect(results.get(missing)?.diagnostics.map((d) => d.code)).toEqual([
      'read-error',
    ]);
  });

  it.each([
    [
      "import { createElement as make } from 'react'; import { T as Text } from 'gt-react';",
      "make(Text, null, 'Save')",
    ],
    [
      "import React from 'react'; import * as GT from 'gt-next';",
      "React.createElement(GT.T, null, 'Save')",
    ],
    [
      "import { jsx as _jsx } from 'react/jsx-runtime'; import { T } from 'gt-react';",
      "_jsx(T, { children: 'Save' })",
    ],
    [
      "const runtime = require('react/jsx-runtime'); const GT = require('gt-next');",
      "(0, runtime.jsx)(GT.T, { children: 'Save' })",
    ],
    [
      "const { jsx } = require('react/jsx-runtime'); const { T } = require('gt-react');",
      "jsx(T, { children: 'Save' })",
    ],
  ])(
    'extracts a compiled React library expression with %s',
    async (imports, expression) => {
      const file = write('library.js', imports + expression + ';');
      expect((await scan(file)).get(file)).toEqual({
        diagnostics: [],
        sites: [
          {
            start: imports.length,
            end: imports.length + expression.length,
            kind: 'direct',
            hashes: [hashSource({ dataFormat: 'JSX', source: 'Save' })],
          },
        ],
      });
    }
  );

  it('reports an escaped component, a shadowed factory and dynamic compiled props', async () => {
    const source = `import { jsx } from 'react/jsx-runtime'; import { T } from 'gt-react';
      wrap(T); function other(jsx) { return jsx(T, { children: 'Save' }); }
      jsx(T, { ...props, children: 'Save' });`;
    const file = write('library.js', source);
    const result = (await scan(file)).get(file);
    expect(result?.sites).toEqual([]);
    expect(result?.diagnostics.map((d) => d.code)).toEqual(
      Array(3).fill('unresolved-reader')
    );
  });

  it('keeps deferred status for configured aliases and unresolved message calls', async () => {
    const source =
      "import { msg } from 'gt-next'; const note = msg({context:'button'}); note`Go`; msg(input);";
    const file = write('deferred.ts', source);
    const result = (await scan(file)).get(file);
    expect(result?.sites.map(({ kind, hashes }) => [kind, hashes])).toEqual([
      ['deferred', [tree('Go', 'button')]],
      ['deferred', []],
    ]);
    expect(result?.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'unresolved-reader',
        start: source.indexOf('msg(input)'),
        end: source.length - 1,
      })
    );
  });

  it('reports an unwrapped JSX expression at the complete component span', async () => {
    const source = "import { T } from 'gt-next'; <T>Hi {user}</T>;";
    const file = write('dynamic.jsx', source);
    const result = (await scan(file)).get(file);
    const start = source.indexOf('<T>');
    expect(result?.sites).toEqual([
      { start, end: source.length - 1, kind: 'unknown', hashes: [] },
    ]);
    expect(result?.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'unresolved-reader', start })
    );
  });

  it('marks a partially resolved JSX site when its derivation emits a warning', async () => {
    const source =
      "import { T, Derive } from 'gt-next'; <T>Hello <Derive>{missing()}</Derive></T>;";
    const file = write('partial.jsx', source);
    const result = (await scan(file)).get(file);
    const start = source.indexOf('<T>');
    expect(result?.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'unresolved-reader', start })
    );
    expect(result?.sites.map(({ hashes }) => hashes)).toEqual([
      [hashSource({ dataFormat: 'JSX', source: ['Hello ', []] })],
    ]);
  });
});

it.each(["const data={color:'red'};", "import {data} from './data';"])(
  'marks mutable JSX derivations unresolved for %s',
  async (setup) => {
    const data = write('data.js', "export const data={color:'red'};");
    const file = write(
      'view.jsx',
      "import {T,derive,Derive} from 'gt-next';" +
        setup +
        "data.color='blue'; <T context={derive(data.color)}>Sunflower</T>; <T>Color <Derive>{data.color}</Derive></T>;"
    );
    const result = (await scan(file, data)).get(file);
    expect(
      result?.diagnostics
        .filter((d) => d.code === 'unresolved-reader')
        .map((d) => d.start)
    ).toEqual(result?.sites.map((s) => s.start));
    expect(result?.sites).toHaveLength(2);
  }
);

it.each([
  "data.color='blue'; const color=data.color;",
  "const alias=data; alias.color='blue'; const color=data.color;",
  "const alias=data; alias.color='blue'; const value=data.color; const color=value;",
])(
  'reports a property read reached through a derived JSX binding for %s',
  async (code) => {
    const file = write(
      'alias.jsx',
      "import {T,derive} from 'gt-next'; const data={color:'red'};" +
        code +
        '<T context={derive(color)}>Sunflower</T>;'
    );
    const result = (await scan(file)).get(file);
    expect(result?.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'unresolved-reader',
        start: result?.sites[0]?.start,
      })
    );
  }
);

it.each([
  "function label() { if (menu) return 'menu'; return fallback; }",
  "function nested() { if (menu) return 'menu'; return fallback; } function label() { return nested(); }",
  "import { arrow } from './label'; function label() { return arrow(); }",
  "const label = () => { if (menu) return fallback; return 'menu'; };",
  "function label() { if (menu) return 'menu'; return; }",
  "const label = () => { if (menu) return 'menu'; };",
  "import { label } from './label';",
  "import { arrow as label } from './label';",
])(
  'retains uncertainty across every JSX helper return in %s',
  async (setup) => {
    const helper = write(
      'label.ts',
      "export function label(fallback) { if (menu) return 'menu'; return fallback; } export const arrow = (fallback) => { if (menu) return fallback; return 'menu'; };"
    );
    const file = write(
      'view.tsx',
      "import { T, derive } from 'gt-next'; " +
        setup +
        '<T context={derive(label())}>Open</T>;'
    );
    const result = (await scan(file, helper)).get(file);
    expect(result?.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'unresolved-reader',
        start: result?.sites[0]?.start,
      })
    );
  }
);

it('keeps complete JSX return alternatives when all branches resolve', async () => {
  const file = write(
    'view.tsx',
    "import { T, derive } from 'gt-next'; function label() { if (menu) return 'menu'; return 'heading'; } <T context={derive(label())}>Open</T>;"
  );
  const result = (await scan(file)).get(file);
  expect(result?.diagnostics).toEqual([]);
  expect(result?.sites[0]?.hashes).toHaveLength(2);
});

it('does not report inferred hashes as exact when JSX overrides the runtime hash', async () => {
  const file = write(
    'view.tsx',
    "import { T } from 'gt-next'; <T _hash='0123456789abcdef'>Save</T>; <T _hash={override}>Save</T>;"
  );
  const result = (await scan(file)).get(file);
  expect(result?.sites).toHaveLength(2);
  expect(
    result?.diagnostics
      .filter((d) => d.code === 'unresolved-reader')
      .map((d) => d.start)
  ).toEqual(result?.sites.map((s) => s.start));
});

it('uses cooked strings for escaped JSX template contexts', async () => {
  const file = write(
    'view.tsx',
    "import {T} from 'gt-next'; <T context={`a\\nb`}>Save</T>; <T context={'a\\nb'}>Save</T>;"
  );
  const result = (await scan(file)).get(file);
  expect(result?.diagnostics).toEqual([]);
  expect(result?.sites.map((s) => s.hashes)).toEqual(
    Array(2).fill([
      hashSource({ dataFormat: 'JSX', source: 'Save', context: 'a\nb' }),
    ])
  );
});

it.each([true, false])(
  'marks the helper site unknown when only one caller has static options (dynamic first: %s)',
  async (dynamicFirst) => {
    const helper = write(
      'label.js',
      'export function render(t){return t`Save`;}'
    );
    const caller = (name: string, context: string) =>
      write(
        name + '.js',
        "import { useGT } from 'gt-next'; import { render } from './label'; const t=useGT(); render(t({context:" +
          context +
          '}));'
      );
    const fixed = caller('fixed', "'button'");
    const dynamic = caller('dynamic', 'runtimeContext');
    const result = (
      await scan(
        helper,
        ...(dynamicFirst ? [dynamic, fixed] : [fixed, dynamic])
      )
    ).get(helper);
    expect(result?.sites[0]?.hashes).toEqual([tree('Save', 'button')]);
    expect(result?.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'unresolved-reader',
        start: result?.sites[0]?.start,
      })
    );
  }
);

it.each([
  "function label(){if (flag) return 'menu';}",
  "function label(){if (flag) return 'menu';return;}",
  "const label = () => {if (flag) return 'menu';};",
  "const label = () => {if (flag) return; return 'menu';};",
  "import {label} from './label';",
])('does not certify incomplete JSX child returns in %s', async (helper) => {
  const lib = write(
    'label.ts',
    "export const label=()=>{if(flag) return 'menu';};"
  );
  const expression = '<T>Open <Derive>{label()}</Derive></T>';
  const source = "import {T, Derive} from 'gt-next';" + helper + expression;
  const file = write('view.tsx', source);
  const result = (await scan(file, lib)).get(file);
  expect(result?.diagnostics).toContainEqual(
    expect.objectContaining({
      code: 'unresolved-reader',
      start: source.indexOf(expression),
      end: source.length,
    })
  );
});

it('includes both JSX child hashes for explicit string and null returns', async () => {
  const file = write(
    'view.tsx',
    "import {T,Derive} from 'gt-next'; function label(){if(flag) return 'menu';return null;} <T>Open <Derive>{label()}</Derive></T>"
  );
  const result = (await scan(file)).get(file);
  expect(result?.diagnostics).toEqual([]);
  expect(result?.sites[0]?.hashes).toEqual([
    '1be5be09518bf835',
    'dcba593d823fc5f5',
  ]);
});

it('uses the runtime variable name for quoted and expression-valued names', async () => {
  const file = write(
    'view.tsx',
    "import {T,Var} from 'gt-next'; <T>Hello <Var name='user'>{text}</Var>!</T>; <T>Hello <Var name={'user'}>{text}</Var>!</T>; <T>Hello <Var name={`user`} children={text}/>!</T>;"
  );
  const result = (await scan(file)).get(file);
  expect(result?.diagnostics).toEqual([]);
  expect(result?.sites.map((s) => s.hashes)).toEqual(
    Array(3).fill(['d2c2f7cb2fee8322'])
  );
});

it.each([
  '<Var name={name}>{text}</Var>',
  "<Var name='user' {...props}>{text}</Var>",
  '<Var {...props}>{text}</Var>',
  '<b {...props}/>',
  '<b children={text}/>',
  '<b title={text}>Hello</b>',
  '<Derive children={text}/>',
])('reports uncertainty on the owning translation for %s', async (child) => {
  const start = "import {T,Var,Derive} from 'gt-next'; ";
  const source = start + '<T>Hello ' + child + '!</T>';
  const file = write('view.tsx', source);
  const result = (await scan(file)).get(file);
  expect(result?.diagnostics).toContainEqual(
    expect.objectContaining({
      code: 'unresolved-reader',
      start: start.length,
      end: source.length,
    })
  );
});

// These lookup hashes come from React's prepareT and hashContent with the same JSX.
it.each([
  ['<T>Open {false}</T>', '56285aea72393a20'],
  ['<T>Open {null}</T>', '56285aea72393a20'],
  ['<T>{true}Open </T>', '56285aea72393a20'],
  ['<T>Open {/* comment */}</T>', '5b79eaa7f68c554c'],
  ['<T>Open <b>{0}</b></T>', '1be5be09518bf835'],
  ['<T>Open <b>{-0}</b></T>', '1be5be09518bf835'],
  ['<T>Open <b>{0 as const}</b></T>', '1be5be09518bf835'],
  ['<T>Open <b>{"0"}</b></T>', '4eaeed8c8543b088'],
  ['<T>Open <b>{0}pt</b></T>', 'f543b3a329374367'],
  ['<T children=""/>', '5a72d4120af78654'],
  ['<T children="hello&#10;world"/>', '6948b2275c98b2f4'],
  ['<T><b children="hello&#10;world"/></T>', '06e81699aad8ca15'],
])('preserves React child values and array shape in %s', async (jsx, hash) => {
  const file = write('view.tsx', "import {T} from 'gt-next'; " + jsx);
  const result = (await scan(file)).get(file);
  expect(result?.diagnostics).toEqual([]);
  expect(result?.sites.map((site) => site.hashes)).toEqual([[hash]]);
});

it('reads JSX children props as child nodes', async () => {
  const file = write(
    'view.tsx',
    "import {T} from 'gt-next'; <T children={<b>Save</b>} />; <T><b>Save</b></T>; <T><b children={'Save'}/></T>; <T children={text}><b>Save</b></T>; <T children={<b>Save</b>}>{/* comment */}</T>;"
  );
  const result = (await scan(file)).get(file);
  expect(result?.diagnostics).toEqual([]);
  expect(result?.sites).toHaveLength(5);
  expect(result?.sites.map((s) => s.hashes)).toEqual(
    Array(5).fill(result?.sites[1]?.hashes)
  );
});

it.each([
  "let label=()=> 'A'; label=()=> 'B';",
  "function label(){return 'A';} label=()=> 'B';",
  "import {label} from './label';",
  'const count=1; function label(){return `panel-${count + 1}`;}',
])(
  'rejects uncertain helper values in contexts and children for %s',
  async (setup) => {
    const lib = write('label.ts', "export let label=()=> 'A'; label=()=> 'B';");
    const file = write(
      'view.tsx',
      "import {T,Derive,derive} from 'gt-next'; " +
        setup +
        ' <T context={derive(label())}>Open</T>; <T>Open <Derive>{label()}</Derive></T>;'
    );
    const result = (await scan(file, lib)).get(file);
    expect(result?.sites).toHaveLength(2);
    expect(
      result?.diagnostics
        .filter((d) => d.code === 'unresolved-reader')
        .map((d) => d.start)
    ).toEqual(result?.sites.map((s) => s.start));
  }
);

it('only certifies addition when string concatenation is known', async () => {
  const file = write(
    'view.tsx',
    "import {T,derive} from 'gt-next'; const count=1; <T context={derive(`panel-${count + 1}`)}>Open</T>; <T context={derive('panel-' + count)}>Open</T>;"
  );
  const result = (await scan(file)).get(file);
  expect(
    result?.diagnostics
      .filter((d) => d.code === 'unresolved-reader')
      .map((d) => d.start)
  ).toEqual([result?.sites[0]?.start]);
  expect(result?.sites[1]?.hashes).toEqual([
    hashSource({ dataFormat: 'JSX', source: 'Open', context: 'panel-1' }),
  ]);
});

it.each([
  "export function label(){return 'outer';}",
  "const actual=()=> 'outer'; export {actual as label};",
])(
  'uses the exported binding despite shadowed helper names in %s',
  async (declaration) => {
    const lib = write(
      'label.ts',
      "function unrelated(){function label(){return 'inner';}} " + declaration
    );
    const file = write(
      'view.tsx',
      "import {T,derive,Derive} from 'gt-next'; import {label} from './label'; <T context={derive(label())}>Open</T>; <T>Open <Derive>{label()}</Derive></T>; <T>Open <Derive>{'outer'}</Derive></T>;"
    );
    const result = (await scan(file, lib)).get(file);
    expect(result?.diagnostics).toEqual([]);
    expect(result?.sites[0]?.hashes).toEqual([
      hashSource({ dataFormat: 'JSX', source: 'Open', context: 'outer' }),
    ]);
    expect(result?.sites[1]?.hashes).toEqual(result?.sites[2]?.hashes);
  }
);

it.each(['null', 'false'])(
  'keeps nullable JSX helper returns through local bindings (%s)',
  async (empty) => {
    const helper = write(
      'label.ts',
      "const actual = (flag: boolean) => flag ? 'menu' : " +
        empty +
        '; export { actual as label };'
    );
    const file = write(
      'view.tsx',
      "import { T, Derive } from 'gt-next'; import { label } from './label'; const text = label(flag); const copy = text; const typed = label(flag) as string | null | boolean; <T>Open <Derive>{text}</Derive></T>; <T>Open <Derive>{label(flag)}</Derive></T>; <T>Open <Derive>{copy}</Derive></T>; <T>Open <Derive>{typed}</Derive></T>;"
    );
    const result = (await scan(file, helper)).get(file);
    expect(result?.diagnostics).toEqual([]);
    expect(result?.sites[1]?.hashes).toHaveLength(2);
    expect(result?.sites.map((s) => s.hashes)).toEqual(
      Array(4).fill(result?.sites[1]?.hashes)
    );
  }
);

it.each([true, false])(
  'resolves a re-exported variable in a renamed helper (scanned first: %s)',
  async (helperFirst) => {
    const barrel = write('ui.ts', "export { Var as V } from 'gt-next';");
    const helper = write(
      'label.tsx',
      "import {V} from './ui'; const actual = () => <V name='user'>Bob</V>; export {actual as label};"
    );
    const file = write(
      'view.tsx',
      "import { T, Derive, Var } from 'gt-next'; import {label} from './label'; <T>Hey <Derive>{label()}</Derive></T>; <T>Hey <Derive><Var name='user'>Bob</Var></Derive></T>;"
    );
    const result = (
      await scan(
        ...(helperFirst ? [helper, barrel, file] : [file, barrel, helper])
      )
    ).get(file);
    expect(result?.diagnostics).toEqual([]);
    expect(result?.sites[1]?.hashes).toHaveLength(1);
    expect(result?.sites[0]?.hashes).toEqual(result?.sites[1]?.hashes);
  }
);

it.each([
  'flag ? "menu" : -count',
  'label(count)',
  'label(count) as number',
  '!1',
])(
  'does not certify source text as a unary JSX result for %s',
  async (expression) => {
    const helper = write(
      'label.ts',
      'const actual = (count: number) => -count; export {actual as label};'
    );
    const file = write(
      'view.tsx',
      "import { T, Derive } from 'gt-next'; import { label } from './label'; export function Page({count,flag}) { const text = " +
        expression +
        '; return <T>Open <Derive>{text}</Derive></T>; }'
    );
    const result = (await scan(file, helper)).get(file);
    expect(result?.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'unresolved-reader',
        start: result?.sites[0]?.start,
      })
    );
  }
);

it.each([
  "'menu' as const",
  "'me' + 'nu'",
  "('me' + 'nu') satisfies string",
  "`me${'nu'}`",
])(
  'resolves a known string in a renamed JSX helper returning %s',
  async (expression) => {
    const helper = write(
      'label.ts',
      'const actual=()=>' + expression + '; export {actual as label};'
    );
    const file = write(
      'view.tsx',
      "import { T, Derive } from 'gt-next'; import { label } from './label'; const text = label(); <T>Open <Derive>{text}</Derive></T>; <T>Open <Derive>{'menu'}</Derive></T>;"
    );
    const result = (await scan(file, helper)).get(file);
    expect(result?.diagnostics).toEqual([]);
    expect(result?.sites[0]?.hashes).toEqual(result?.sites[1]?.hashes);
    expect(result?.sites[0]?.hashes).toHaveLength(1);
  }
);

it.each(["'panel-' + n", '`panel-${n}`'])(
  'preserves finite string alternatives in a JSX binding with %s',
  async (expression) => {
    const file = write(
      'view.tsx',
      "import { T, Derive } from 'gt-next'; const n=1; const text=flag ? " +
        expression +
        " : 'menu'; <T>Open <Derive>{text}</Derive></T>; <T>Open <Derive>{flag?'panel-1':'menu'}</Derive></T>;"
    );
    const result = (await scan(file)).get(file);
    expect(result?.diagnostics).toEqual([]);
    expect(result?.sites[0]?.hashes).toHaveLength(2);
    expect(result?.sites[0]?.hashes).toEqual(result?.sites[1]?.hashes);
  }
);

it.each([true, false])(
  'does not count helper import normalization as a namespace consumer (helper first: %s)',
  async (first) => {
    const barrel = write('ui.ts', "export { T as Title } from 'gt-next';");
    const helper = write(
      'label.ts',
      "import * as UI from './ui'; export { UI }; export function label(){ return 'menu'; }"
    );
    const file = write(
      'view.tsx',
      "import { Derive, T } from 'gt-next'; import {UI, label} from './label'; <UI.Title>Open <Derive>{label()}</Derive></UI.Title>; <T>Open <Derive>{'menu'}</Derive></T>;"
    );
    const results = await scan(
      ...(first ? [helper, barrel, file] : [file, barrel, helper])
    );
    expect([...results.values()].flatMap((r) => r.diagnostics)).toEqual([]);
    const sites = results.get(file)?.sites;
    expect(sites).toHaveLength(2);
    expect(sites?.[0]?.hashes).toEqual(sites?.[1]?.hashes);
  }
);

it.each([
  "'menu\\n' + 'title'",
  "'menu\\ntitle'",
  "`menu\\n${'title'}`",
  "flag ? 'menu\\n' + 'title' : `menu\\n${'title'}`",
])(
  'preserves evaluated whitespace in a derived JSX helper returning %s',
  async (value) => {
    const helper = write(
      'label.ts',
      'export function label() {return ' + value + ';}'
    );
    const file = write(
      'view.tsx',
      "import {T,Derive} from 'gt-next'; import {label} from './label'; const text = label(); <T>Open <Derive>{text}</Derive></T>;"
    );
    const result = (await scan(file, helper)).get(file);
    expect(result?.diagnostics).toEqual([]);
    expect(result?.sites[0]?.hashes).toEqual(['50196c50e156b070']);
  }
);

it.each([
  "async function word() { return 'menu' }",
  "function* word() { return 'menu' }",
  "const word = async () => 'menu';",
])(
  'rejects an interpolated promise or iterator from %s',
  async (declaration) => {
    const helper = write(
      'label.ts',
      declaration + ' export function label() { return `${word()}`; }'
    );
    const file = write(
      'view.tsx',
      "import {T,Derive} from 'gt-next';import {label} from './label';const text=label(); <T>Open <Derive>{text}</Derive></T>;"
    );
    const result = (await scan(file, helper)).get(file);
    expect(result?.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'unresolved-reader',
        start: result?.sites[0]?.start,
      })
    );
  }
);

it('distinguishes a direct await from an unawaited call in a derived context', async () => {
  const file = write(
    'view.tsx',
    "import {T,derive} from 'gt-next';async function word(){return 'menu'} async function Page(){ return <><T context={derive(await word())}>Open</T><T context={derive(word())}>Open</T></> }"
  );
  const result = (await scan(file)).get(file);
  expect(result?.sites[0]?.hashes).toEqual([
    hashSource({ source: 'Open', dataFormat: 'JSX', context: 'menu' }),
  ]);
  expect(
    result?.diagnostics
      .filter((d) => d.code === 'unresolved-reader')
      .map((d) => d.start)
  ).toEqual([result?.sites[1]?.start]);
});

it.each(['0', '+0', '-0', '-0 as const'])(
  'matches a lone numeric zero to an absent derived child (%s)',
  async (expression) => {
    const file = write(
      'zero.tsx',
      "import {T,Derive} from 'gt-next'; const zero = " +
        expression +
        "; <T>Open <Derive>{zero}</Derive></T>; <T>Open <Derive>{'0'}</Derive></T>; <T>Open <Derive>{zero}x</Derive></T>;"
    );
    const result = (await scan(file)).get(file);
    expect(result?.diagnostics).toEqual([]);
    // Hashes from prepareT for 0, "0" and [0, "x"] respectively.
    expect(result?.sites.map((s) => s.hashes)).toEqual([
      ['1be5be09518bf835'],
      ['4eaeed8c8543b088'],
      ['a12d8c90b5a940a0'],
    ]);
  }
);

it('keeps numeric and string zero distinct through helper branches', async () => {
  const file = write(
    'choice.tsx',
    "import {T,Derive} from 'gt-next'; const label=()=> flag ? -0 : '0'; <T>Open <Derive>{label()}</Derive></T>;"
  );
  const result = (await scan(file)).get(file);
  expect(result?.diagnostics).toEqual([]);
  expect(result?.sites[0]?.hashes).toEqual([
    '1be5be09518bf835',
    '4eaeed8c8543b088',
  ]);
});

it.each(['0', '+0', '-0', 'zero', 'getZero()'])(
  'keeps a numeric zero at the root with autoderive for %s',
  async (expression) => {
    const file = write(
      'zero.tsx',
      "import {T} from 'gt-next'; const zero=0;function getZero(){return 0;} <T>{" +
        expression +
        '}</T>;'
    );
    const result = (
      await extractSites(
        [file],
        { conditionNames: [] },
        { ...GT_PARSING_FLAGS_DEFAULT, autoderive: true }
      )
    ).get(file);
    expect(result?.diagnostics).toEqual([]);
    expect(result?.sites[0]?.hashes).toEqual(['44badb52978bb812']);
  }
);

it.each([
  'pending',
  'copy',
  'forward()',
  'asyncForward()',
  'flag ? pending : word()',
  'pending as Promise<string>',
])(
  'keeps an explicit await through value-preserving expressions (%s)',
  async (expression) => {
    const helper = write(
      'word.ts',
      "export async function word() {return 'menu' as const} export function forward() {return word()} export async function asyncForward(){return forward()}"
    );
    const file = write(
      'page.tsx',
      "import {T,derive} from 'gt-next';import {word,forward,asyncForward} from './word';async function Page(){const pending=word();const copy=pending;return <T context={derive(await (" +
        expression +
        '))}>Open</T>}'
    );
    const result = (await scan(file, helper)).get(file);
    expect(result?.diagnostics).toEqual([]);
    expect(result?.sites[0]?.hashes).toEqual(['aaad45ecdd346699']);
  }
);

it.each([
  "'prefix-' + pending",
  '`${pending}`',
  'unawaitedInside()',
  'iterator()',
])(
  'does not pass an outer await through string coercion or generators (%s)',
  async (expression) => {
    const file = write(
      'page.tsx',
      "import {T,derive} from 'gt-next';async function word(){return 'menu'} function unawaitedInside(){return `${word()}`;} function* iterator(){return 'menu'} async function Page(){const pending=word();return <T context={derive(await (" +
        expression +
        '))}>Open</T>}'
    );
    const result = (await scan(file)).get(file);
    expect(result?.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'unresolved-reader' })
    );
  }
);

it.each([
  "case 'a': return 'menu' as const; default: return 'heading' as const;",
  "default: { return 'heading' } case 'a': return 'menu';",
  "case 'a': return 'menu'; case 'b': return 'heading'; default: throw Error();",
])(
  'recognizes a terminating switch in an awaited context helper (%s)',
  async (arms) => {
    const helper = write(
      'label.ts',
      'export async function label(kind:string) { switch (kind) { ' +
        arms +
        ' } }'
    );
    const file = write(
      'page.tsx',
      "import {T,derive} from 'gt-next'; import {label} from './label'; async function Page(){const pending=label(kind);return <T context={derive(await pending)}>Open</T>}"
    );
    const result = (await scan(file, helper)).get(file);
    expect(result?.diagnostics).toEqual([]);
    expect(result?.sites[0]?.hashes).toEqual(
      ['menu', 'heading']
        .map((context) =>
          hashSource({ source: 'Open', dataFormat: 'JSX', context })
        )
        .sort()
    );
  }
);

it.each([
  "case 'a': return 'menu';",
  "case 'a': return 'menu'; default: break;",
  "case 'a': return 'menu'; default: if (flag) break; return 'heading';",
  "case 'a': return 'menu'; default: if (flag) return 'heading';",
])('keeps a possible switch exit unresolved (%s)', async (arms) => {
  const file = write(
    'switch.tsx',
    "import {T,derive} from 'gt-next'; function label(){ switch(kind) {" +
      arms +
      '} } <T context={derive(label())}>Open</T>;'
  );
  const result = (await scan(file)).get(file);
  expect(result?.diagnostics).toContainEqual(
    expect.objectContaining({
      code: 'unresolved-reader',
      start: result?.sites[0]?.start,
    })
  );
});
