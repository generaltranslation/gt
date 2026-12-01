import { transformSync } from '@babel/core';
import reactCompiler from 'babel-plugin-react-compiler';
import * as gtI18n from 'gt-i18n';
import { beforeAll, describe, expect, it } from 'vitest';
import { lowerTaggedTemplates } from '../babel';
import { evaluateModule } from './gtReactHarness';

type CompilerEvent = { kind: string; detail?: { reason?: string } };

function transform(code: string, plugins: unknown[]): string {
  return transformSync(code, {
    babelrc: false,
    configFile: false,
    filename: 'App.tsx',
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

  const compile = (lower: boolean) => {
    const events: CompilerEvent[] = [];
    const code = transform(component, [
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
  ])('renders the %s as the template does', (_, body) => {
    const expected = run(body, false).render();
    expect(run(body, true).render()).toBe(expected);
  });

  it('passes the same strings array for a site on every call, as a template does', () => {
    const body = `export const render = (x) => part\`a\\u{62} \${x} \\unicode\`;`;
    const before = run(body, false).render as unknown as (x: number) => {
      strings: TemplateStringsArray;
    };
    const after = run(body, true).render as unknown as typeof before;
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
  });
});
