import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from '@babel/core';
import reactJsx from '@babel/plugin-transform-react-jsx';
import reactCompiler from 'babel-plugin-react-compiler';
import * as gtI18n from 'gt-i18n';
import { hashSource } from 'generaltranslation/id';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { lowerTaggedTemplates, precomputeMessages } from '../babel';
import { evaluateModule } from './gtReactHarness';
import { transformWithPlugin } from './transformWithPlugin';

// Counts the hashes, which are a SHA-256 each, without changing them.
vi.mock('generaltranslation/id', async (importOriginal) => {
  const id = await importOriginal<typeof import('generaltranslation/id')>();
  return { ...id, hashSource: vi.fn(id.hashSource) };
});

type CompilerEvent = { kind: string; detail?: { reason?: string } };

// A file of this package, which resolves the GT runtime built in this repo.
const HERE = fileURLToPath(new URL('./App.tsx', import.meta.url));

function transform(code: string, plugins: unknown[], filename = HERE): string {
  return transformSync(code, {
    babelrc: false,
    configFile: false,
    filename,
    parserOpts: { plugins: ['jsx', 'typescript'] },
    plugins: plugins as never,
  })!.code!;
}

describe('with React Compiler', () => {
  const component = `
import { useGT, msg, part, plural } from 'gt-react-native';
const greeting = msg\`Welcome, \${{ name: 'Ann' }}\`;
export function Files({ name, count, dir }) {
  const t = useGT();
  return (
    <p title={t({ context: 'tooltip' })\`Open \${dir}\`}>
      {t\`Hello \${{ name }}!\`}
      {t\`\${plural(count, { one: part\`\${count} file\`, other: part\`\${count} files\` })}\`}
      {greeting.toString()}
    </p>
  );
}
`;

  const compile = (lower: boolean, precompute = false) => {
    const events: CompilerEvent[] = [];
    const code = transform(component, [
      ...(precompute ? [precomputeMessages] : []),
      ...(lower ? [lowerTaggedTemplates] : []),
      [
        reactCompiler,
        {
          logger: {
            logEvent: (_: string, event: CompilerEvent) => events.push(event),
          },
        },
      ],
    ]);
    return {
      code,
      kinds: events.map((event) => event.kind),
      reasons: events.map((event) => event.detail?.reason),
    };
  };

  it('skips a component with an interpolated tagged template', () => {
    const { code, kinds, reasons } = compile(false);
    expect(new Set(kinds)).toEqual(new Set(['CompileError']));
    expect(new Set(reasons)).toEqual(
      new Set([
        '(BuildHIR::lowerExpression) Handle tagged template with interpolations',
      ])
    );
    expect(code).not.toContain('react/compiler-runtime');
  });

  it('compiles the component once its GT templates are calls', () => {
    const { code, kinds } = compile(true);
    expect(kinds).toEqual(['CompileSuccess']);
    expect(code).toContain('import { c as _c } from "react/compiler-runtime"');
    expect(code).toContain('const $ = _c(');
    expect(code).toContain('})(_templateObject2(), dir);');
    expect(code).not.toMatch(/\w`/);
  });

  it('compiles the component with its messages hashed first', () => {
    const { code, kinds } = compile(true, true);
    expect(kinds).toEqual(['CompileSuccess']);
    expect(code).toContain('const $ = _c(');
    expect(code).toMatch(
      /t\(\{\s*\$_hash: "[0-9a-f]{16}",\s*\$_tree: \["Hello "/
    );
    expect(code).not.toMatch(/\w`/);
  });

  const compileAfterBundler = async (lower: boolean) => {
    const built = await transformWithPlugin(
      { precomputeMessages: true, lowerTaggedTemplates: lower },
      component
    );
    const events: CompilerEvent[] = [];
    const code = transform(built!, [
      [
        reactCompiler,
        {
          logger: {
            logEvent: (_: string, event: CompilerEvent) => events.push(event),
          },
        },
      ],
    ]);
    return { built: built!, code, kinds: events.map((event) => event.kind) };
  };

  it('skips the component after the bundler plugin, which leaves a template it cannot precompute', async () => {
    const { built, kinds } = await compileAfterBundler(false);
    expect(built).toMatch(
      /t\(\{\s*\$_hash: "[0-9a-f]{16}",\s*\$_tree: \["Hello "/
    );
    expect(built).toContain('`Open ${dir}`');
    expect(new Set(kinds)).toEqual(new Set(['CompileError']));
  });

  it('compiles the component after the bundler plugin lowers the templates it cannot precompute', async () => {
    const { built, code, kinds } = await compileAfterBundler(true);
    expect(kinds).toEqual(['CompileSuccess']);
    expect(code).toContain('const $ = _c(');
    // The precomputed call is kept, and the template the runtime hashes becomes a call with its strings.
    expect(built).toMatch(
      /t\(\{\s*\$_hash: "[0-9a-f]{16}",\s*\$_tree: \["Hello "/
    );
    expect(built).toMatch(
      /context: 'tooltip'\s*\}\)\(_templateObject\d*\(\), dir\)/
    );
    expect(built).not.toMatch(/[\w)]`/);
  });

  it('lowers the templates of a bundler build that injects no hashes', async () => {
    const built = await transformWithPlugin(
      { compileTimeHash: false, lowerTaggedTemplates: true },
      component
    );
    expect(built).toContain('t(_templateObject');
    expect(built).not.toContain('$_hash');
    expect(built).not.toMatch(/[\w)]`/);
  });
});

describe('lowerTaggedTemplates', () => {
  it('leaves templates without values and tags that are not GT alone', () => {
    const source = `import { t } from 'gt-react';
const label = t\`Save\`;
const raw = String.raw\`a\${label}\`;
const local = (s) => s;
const other = local\`b\${label}\`;
function f(t) { return t\`c\${label}\`; }
f(local);`;
    expect(transform(source, [lowerTaggedTemplates])).toBe(
      transform(source, [])
    );
  });

  it('leaves a file that imports no GT package alone', () => {
    const source = `import { t } from 'other';
const label = t\`Hi \${name}\`;`;
    expect(transform(source, [lowerTaggedTemplates])).toBe(
      transform(source, [])
    );
  });

  it('keeps TypeScript type arguments', () => {
    expect(
      transform(
        `import { part } from 'gt-i18n';\nconst p = part<[number]>\`\${1} file\`;`,
        [lowerTaggedTemplates]
      )
    ).toContain('part<[number]>(_templateObject(), 1)');
  });
});

describe('lowered templates at runtime', () => {
  beforeAll(async () => {
    await gtI18n.initializeGT({
      defaultLocale: 'en',
      locales: ['en'],
      loadTranslations: async () => ({}),
    });
  });

  const header = `import { t, m, msg, part, plural, select, num, n } from 'gt-i18n';\n`;
  const run = (body: string, lower: boolean) => {
    const source = header + body;
    const code = lower ? transform(source, [lowerTaggedTemplates]) : source;
    expect(code.includes('_templateObject')).toBe(lower);
    return evaluateModule(code, { 'gt-i18n': gtI18n }) as {
      render: () => string;
    };
  };
  // The bundler plugin, which hashes each template and then lowers it with its own helper, not Babel's.
  const runBundled = async (body: string) => {
    const code = await transformWithPlugin(
      { precomputeMessages: false, lowerTaggedTemplates: true },
      header + body
    );
    expect(code).toContain('_templateObject');
    return evaluateModule(code!, { 'gt-i18n': gtI18n }) as {
      render: () => string;
    };
  };

  it.each([
    [
      'shorthand value',
      'const name = "Ann"; export const render = () => t`Hello ${{ name }}!`;',
    ],
    [
      'named value',
      'const user = { name: "Ann" }; export const render = () => t`Hello ${{ who: user.name }}!`;',
    ],
    [
      'anonymous value',
      'export const render = () => t`You have ${3} items and ${"x"}`;',
    ],
    [
      'formatted value',
      'export const render = () => t`Total ${num({ price: 1234.5 }, { style: "currency", currency: "USD" })}`;',
    ],
    [
      'plural with part',
      'const render1 = (count) => t`${plural(count, { one: part`${n} file in ${{ dir: "src" }}`, other: part`${n} files in ${{ dir: "src" }}` })}`;\nexport const render = () => render1(1) + " | " + render1(4);',
    ],
    [
      'nested part',
      'const render1 = (kind, count) => t`${select(kind, { dir: part`Folder with ${plural(count, { one: part`${n} item`, other: part`${n} items` })}`, other: "File" })}`;\nexport const render = () => render1("dir", 2) + " | " + render1("file", 2);',
    ],
    [
      'options form',
      'export const render = () => t({ context: "button" })`Save ${{ name: "draft" }}`;',
    ],
    [
      'escapes',
      'export const render = () => t`Tab\\there, \\`quoted\\`, \\${notAValue} and $\\{also} for ${{ name: "Ann" }}`;',
    ],
    [
      'msg at module level',
      'const greeting = msg`Welcome, ${{ name: "Ann" }}`;\nexport const render = () => JSON.stringify(greeting) + " " + m(greeting);',
    ],
    [
      'a tag received as a parameter',
      'function label(t, name) { return t`Hi ${{ name }}`; }\nexport const render = () => label(t, "Ann");',
    ],
    [
      'evaluation order',
      'const order = [];\nconst log = (value) => (order.push(value), value);\nexport const render = () => t({ context: log("options") })`${log("a")} then ${{ b: log("b") }}` + " " + order.join();',
    ],
  ])('renders the %s as the template does', async (_, body) => {
    const expected = run(body, false).render();
    expect(run(body, true).render()).toBe(expected);
    expect((await runBundled(body)).render()).toBe(expected);
  });

  it.each([
    ['Babel plugin', (body: string) => run(body, true)],
    ['bundler plugin', runBundled],
  ])(
    'passes the same strings array for a site on every call, as a template does (%s)',
    async (_, lower) => {
      const body = `export const render = (x) => part\`a\\u{62} \${x} \\unicode\`;`;
      const before = run(body, false).render as unknown as (x: number) => {
        strings: TemplateStringsArray;
      };
      const after = (await lower(body)).render as unknown as typeof before;
      const strings = after(1).strings;
      expect(after(2).strings).toBe(strings);
      expect(Object.isFrozen(strings)).toBe(true);
      expect(Object.isFrozen(strings.raw)).toBe(true);
      expect(Object.getOwnPropertyDescriptor(strings, 'raw')?.enumerable).toBe(
        false
      );
      expect([...strings]).toEqual([...before(1).strings]);
      expect([...strings.raw]).toEqual([...before(1).strings.raw]);
      expect([...strings]).toEqual(['ab ', undefined]);
    }
  );
});

describe('precomputeMessages', () => {
  const name = 'Ann';
  const key = (message: unknown) => (message as gtI18n.Msg).$_hash;
  const fr = {
    [hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' })]: 'Enregistrer',
    [key(gtI18n.msg`Hello, ${{ name }}!`)]: ['Bonjour, ', ['name'], ' !'],
    [key(gtI18n.msg({ context: 'button' })`Open ${{ name }}`)]: [
      'Ouvrir ',
      ['name'],
    ],
    [key(
      gtI18n.msg`${gtI18n.plural({ count: 1 }, { one: gtI18n.part`${gtI18n.n} file`, other: gtI18n.part`${gtI18n.n} files` })}`
    )]: [
      ['count', 'plural', { one: [0, ' fichier'], other: [0, ' fichiers'] }],
    ],
    [key(gtI18n.msg`Welcome, ${{ name }}`)]: ['Bienvenue, ', ['name']],
  };

  beforeAll(async () => {
    await gtI18n.initializeGT({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      locale: 'fr',
      loadTranslations: async (locale) => (locale === 'fr' ? fr : {}),
    });
  });

  const source = `import { t, m, msg, part, plural, n } from 'gt-i18n';
const greeting = msg\`Welcome, \${{ name: 'Ann' }}\`;
export const render = (name, count, branches) => [
  t\`Save\`,
  t\`Hello, \${{ name }}!\`,
  t({ context: 'button' })\`Open \${{ name }}\`,
  t\`\${plural({ count }, { one: part\`\${n} file\`, other: part\`\${n} files\` })}\`,
  m(greeting),
  t\`\${plural({ count }, branches)}\`,
].join(' | ');`;
  const branches = { one: 'One left', other: 'Some left' };
  const french =
    'Enregistrer | Bonjour, Ann ! | Ouvrir Ann | 2 fichiers | Bienvenue, Ann | Some left';
  const load = (plugins: unknown[]) =>
    evaluateModule(transform(source, plugins), { 'gt-i18n': gtI18n }) as {
      render: (name: string, count: number, branches: object) => string;
    };

  it('renders each message from the hash it was given at build time', () => {
    const code = transform(source, [precomputeMessages]);
    // A t template becomes a call with its message; a msg keeps its template.
    expect(code).toMatch(
      /t\(\{\s*\$_hash: "[0-9a-f]{16}",\s*\$_tree: \["Hello, "/
    );
    expect(code).toMatch(/msg\(\{\s*\$_hash: "[0-9a-f]{16}"\s*\}\)`Welcome/);
    const compiled = load([precomputeMessages, lowerTaggedTemplates]);
    vi.mocked(hashSource).mockClear();

    expect(compiled.render('Ann', 2, branches)).toBe(french);
    // Only the template whose branches are not written in it is left to hash.
    expect(hashSource).toHaveBeenCalledOnce();
    expect(load([]).render('Ann', 2, branches)).toBe(french);
  });

  it('leaves a file that imports no GT package alone', () => {
    const plain = 'const label = t`Hi ${{ name }}`;';
    expect(transform(plain, [precomputeMessages])).not.toContain('$_hash');
  });

  it.each([
    [
      'an older GT runtime, which would take the call for options',
      'exports.createGT = 1;',
    ],
    ['no GT runtime it can check', undefined],
  ])(
    'keeps the template, with its hash, in a file that resolves %s',
    (_, internal) => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-babel-'));
      if (internal !== undefined) {
        const runtime = path.join(root, 'node_modules/gt-i18n');
        fs.mkdirSync(path.join(runtime, 'dist'), { recursive: true });
        fs.writeFileSync(
          path.join(runtime, 'package.json'),
          JSON.stringify({
            name: 'gt-i18n',
            exports: {
              '.': './dist/index.cjs',
              './internal': './dist/internal.cjs',
            },
          })
        );
        fs.writeFileSync(path.join(runtime, 'dist/index.cjs'), '');
        fs.writeFileSync(path.join(runtime, 'dist/internal.cjs'), internal);
      } else {
        // A directory with node_modules of its own, so nothing above it is found.
        fs.mkdirSync(path.join(root, 'node_modules'));
      }

      const code = transform(
        source,
        [precomputeMessages],
        path.join(root, 'App.tsx')
      );

      expect(code).toMatch(/t\(\{\s*\$_hash: "[0-9a-f]{16}"\s*\}\)`Hello, /);
      expect(code).not.toContain('$_tree');
      fs.rmSync(root, { recursive: true });
    }
  );
});

describe('precomputeMessages with <T> components', () => {
  it('injects _hash on static <T> from gt-react-native matching the bundler plugin', async () => {
    const source = `import { T, Var, Num, Plural, Select } from 'gt-react-native';
import * as gt from 'gt-react-native';
import { T as Translate } from 'gt-react';

export function Screen({ name, count, role }: { name: string; count: number; role: string }) {
  return (
    <>
      <T>Save changes</T>
      <T context="button" maxChars={20} requiresReview>
        Hello <Var name="user">{name}</Var>!
      </T>
      <T>
        <Plural n={count as number} one={<><Num>{count}</Num> file</>}>
          <Num>{count}</Num> files
        </Plural>
      </T>
      <T>
        <Select value={role} admin="Admin">Member</Select>
      </T>
      <gt.T>Namespace text</gt.T>
      <Translate>Aliased text</Translate>
    </>
  );
}`;

    const babelCode = transform(source, [precomputeMessages]);
    const pluginCode = await transformWithPlugin(
      { compileTimeHash: true },
      source
    );

    const extractHashes = (code: string) =>
      Array.from(code.matchAll(/_hash="([0-9a-f]{16})"/g), (m) => m[1]);

    const babelHashes = extractHashes(babelCode);
    const pluginHashes = extractHashes(pluginCode ?? '');

    expect(babelHashes).toHaveLength(6);
    expect(babelHashes).toEqual(pluginHashes);
    expect(babelHashes[0]).toBe(
      hashSource({ source: 'Save changes', dataFormat: 'JSX' })
    );
    expect(babelHashes[4]).toBe(
      hashSource({ source: 'Namespace text', dataFormat: 'JSX' })
    );
    expect(babelHashes[5]).toBe(
      hashSource({ source: 'Aliased text', dataFormat: 'JSX' })
    );
  });

  it('compiles <T> and tagged templates together with React Compiler and JSX transform', () => {
    const source = `import { T, Var, useGT } from 'gt-react-native';
export function Row({ name }: { name: string }) {
  const t = useGT();
  return (
    <p title={t\`Open \${{ name }}\`}>
      <T>Hello <Var name="name">{name}</Var>!</T>
    </p>
  );
}`;
    const events: CompilerEvent[] = [];
    const code = transform(source, [
      precomputeMessages,
      lowerTaggedTemplates,
      [
        reactCompiler,
        {
          logger: {
            logEvent: (_: string, event: CompilerEvent) => events.push(event),
          },
        },
      ],
      [reactJsx, { runtime: 'automatic' }],
    ]);

    const expectedTHash = hashSource({
      source: ['Hello ', { i: 1, k: 'name', v: 'v' }, '!'],
      dataFormat: 'JSX',
    });
    const expectedTemplateHash = hashSource({
      source: ['Open ', ['name']],
      dataFormat: 'MESSAGE_TREE',
    });

    expect(events.map((event) => event.kind)).toEqual(['CompileSuccess']);
    expect(code).toContain('react/compiler-runtime');
    expect(code).toMatch(new RegExp(`[^$]_hash:\\s*"${expectedTHash}"`));
    expect(code).toMatch(new RegExp(`\\$_hash:\\s*"${expectedTemplateHash}"`));
  });

  it('leaves dynamic, undefined, Derive, spread, interpolated-name, and pre-hashed <T> untouched while hashing valid siblings', () => {
    const source = `import { T, Var, Derive, derive } from 'gt-react-native';
export function Mixed({ text, tone, kind, extra, contentProps, varProps }: {
  text: string;
  tone: 'a' | 'b';
  kind: string;
  extra: Record<string, unknown>;
  contentProps: Record<string, unknown>;
  varProps: Record<string, unknown>;
}) {
  return (
    <>
      <T>{text}</T>
      <T>{undefined}</T>
      <T children={undefined} />
      <T>Static valid</T>
      <T><Derive>{text}</Derive></T>
      <T context={derive(tone)}>Derived ctx</T>
      <T {...extra}>Spread</T>
      <T><Var name={\`user-\${kind}\`}>{text}</Var></T>
      <T><b {...contentProps} /></T>
      <T><b children="Save" {...contentProps} /></T>
      <T><Var {...varProps}>{text}</Var></T>
      <T><Var name="user" {...varProps}>{text}</Var></T>
      <T><b {...contentProps}>Shadowed spread</b></T>
      <T><Var {...varProps} name="user">{text}</Var></T>
      <T _hash="custom-hash">Already hashed</T>
      <T>Second valid</T>
    </>
  );
}`;

    const code = transform(source, [precomputeMessages]);
    const staticHash = hashSource({
      source: 'Static valid',
      dataFormat: 'JSX',
    });
    const secondHash = hashSource({
      source: 'Second valid',
      dataFormat: 'JSX',
    });
    const shadowedChildHash = hashSource({
      source: { t: 'b', i: 1, c: 'Shadowed spread' },
      dataFormat: 'JSX',
    });
    const shadowedVarHash = hashSource({
      source: { i: 1, k: 'user', v: 'v' },
      dataFormat: 'JSX',
    });

    expect(code).toContain(`<T _hash="${staticHash}">Static valid</T>`);
    expect(code).toContain(`<T _hash="${secondHash}">Second valid</T>`);
    expect(code).toContain(
      `<T _hash="${shadowedChildHash}"><b {...contentProps}>Shadowed spread</b></T>`
    );
    expect(code).toContain(
      `<T _hash="${shadowedVarHash}"><Var {...varProps} name="user">{text}</Var></T>`
    );
    expect(code).toContain('<T>{text}</T>');
    expect(code).toContain('<T><Derive>{text}</Derive></T>');
    expect(code).toContain('<T context={derive(tone)}>Derived ctx</T>');
    expect(code).toContain('<T {...extra}>Spread</T>');
    expect(code).toContain('<T><Var name={`user-${kind}`}>{text}</Var></T>');
    expect(code).toContain('<T><b {...contentProps} /></T>');
    expect(code).toContain('<T><b children="Save" {...contentProps} /></T>');
    expect(code).toContain('<T><Var {...varProps}>{text}</Var></T>');
    expect(code).toContain(
      '<T><Var name="user" {...varProps}>{text}</Var></T>'
    );
    expect(code).toContain('<T _hash="custom-hash">Already hashed</T>');
  });

  it('injects _hash on already-compiled jsx(T, ...) calls and skips non-GT <T>', () => {
    const compiled = `import { jsx as _jsx } from 'react/jsx-runtime';
import { T } from 'gt-react-native';
export const el = _jsx(T, { children: 'Compiled text' });`;
    const out = transform(compiled, [precomputeMessages]);
    const expectedHash = hashSource({
      source: 'Compiled text',
      dataFormat: 'JSX',
    });
    expect(out).toContain(`_hash: "${expectedHash}"`);

    const nonGt = `import { T } from 'other-ui';
export const el = <T>Untouched</T>;`;
    expect(transform(nonGt, [precomputeMessages])).not.toContain('_hash');
  });
});
