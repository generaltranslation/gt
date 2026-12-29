import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseExpression } from '@babel/parser';
import { isTaggedTemplateExpression } from '@babel/types';
import { hashSource, hashString } from 'generaltranslation/id';
import { msg, num } from 'gt-i18n';
import { isGTMessageHelperName } from 'generaltranslation/internal';
import { extractMessageTemplates } from '../internal-messages';
import { transformWithPlugin } from './transformWithPlugin';
import wireFormatCases from '../../../../../test-fixtures/message-tree-wire-format.json';

const HELPERS =
  't, msg, useGT, getGT, plural, ordinal, select, num, date, time, part, derive, n';
/** For sources that bind `t` to useGT() or getGT() instead of importing it. */
const HOOK_HELPERS = HELPERS.replace(/^t, /, '');

// The fixtures' free variables, as local values like fixtureParity.test.ts:
// only a provably primitive value is hashed as an unnamed variable.
const FIXTURE_VALUES =
  "const first = 'Ada', second = 'Grace', count = 2, role = 'admin', price = 9.5, name = 'Ada';\nconst due = new Date(0);";

const injectedHashes = (output: string | null) =>
  [...(output ?? '').matchAll(/\$_hash: "([^"]*)"/g)].map((match) => match[1]);

// A thrown transform error is logged and also returns null; fail on it.
afterEach(() => {
  const { calls } = consoleError.mock;
  consoleError.mockClear();
  expect(calls).toEqual([]);
});
const consoleError = vi.spyOn(console, 'error');

async function compile(
  body: string,
  options?: { compileTimeHash: boolean },
  helpers = HELPERS,
  source = 'gt-react'
) {
  return transformWithPlugin(
    options,
    `import { ${helpers} } from '${source}';\n${body}\n`
  );
}

describe('extractMessageTemplates', () => {
  const resolve = (name: string) =>
    isGTMessageHelperName(name) ? name : undefined;

  it.each(wireFormatCases)('$name', ({ template, options, tree, hash }) => {
    const metadata = {
      ...options,
      ...(options.maxChars !== undefined && {
        maxChars: Math.abs(options.maxChars),
      }),
      ...(template.includes('derive(') && { staticId: hashString(hash) }),
    };
    expect(extractMessageTemplates(template, resolve)).toEqual([
      { source: tree, metadata, hash },
    ]);
  });

  it('reads an already identified tag and resolves only its local helpers', () => {
    const node = parseExpression(
      'translate({ context: "header" })`${p!(props.count!, { other: gt.part`${gt.n} for ${user.name}` })}`',
      { plugins: ['typescript'] }
    );
    if (!isTaggedTemplateExpression(node)) throw new Error('Expected a tag');
    const helpers = new Map([
      ['p', 'plural'],
      ['gt.part', 'part'],
      ['gt.n', 'n'],
    ]);
    expect(extractMessageTemplates(node, (name) => helpers.get(name))).toEqual(
      extractMessageTemplates(
        't({ context: "header" })`${plural(count, { other: part`${n} for ${name}` })}`',
        resolve
      )
    );
  });

  it('uses the runtime variable name for stored objects in holes and helpers', () => {
    const cost = { cost: 3 };
    const runtime = msg`Total: ${cost} / ${num(cost)}`;
    if (typeof runtime === 'string') throw new Error('Expected a message tree');
    const [message] = extractMessageTemplates(
      'msg`Total: ${cost} / ${num(cost)}`',
      resolve,
      (name) => (name === 'cost' ? '{ cost: 3 }' : undefined)
    );
    expect(message).toMatchObject({
      source: runtime.tree,
      hash: runtime.$_hash,
    });
  });

  it('preserves await in a template extracted from an async function', () => {
    expect(
      extractMessageTemplates(
        't`Hello, ${{ name: await loadName() }}!`',
        resolve
      )
    ).toEqual(extractMessageTemplates('t`Hello, ${{ name }}!`', resolve));
  });

  it('keeps dynamic values anonymous without guessing helpers from their spelling', () => {
    const [message] = extractMessageTemplates(
      'gt.msg({ "context": "footer" } as const)`${date()} ${props.name as string}`',
      () => undefined
    );
    expect(message.source).toEqual([['_gt_1'], ' ', ['_gt_2']]);
    expect(message.metadata).toEqual({ context: 'footer' });
  });

  it('combines finite derive values across nested parts without duplicates', () => {
    const template =
      't`${derive(a ? "A" : "B")} ${select(role, { other: part`${derive(b ? "X" : c ? "Y" : "X")}` })}`';
    const entries = extractMessageTemplates(template, resolve);
    const hashes = entries.map(({ hash }) => hash).sort();
    expect(new Set(entries.map(({ metadata }) => metadata.staticId))).toEqual(
      new Set([hashString(hashes.join('-'))])
    );
    expect(entries.map(({ source }) => source)).toEqual([
      ['A ', ['_gt_1', 'select', { other: 'X' }]],
      ['A ', ['_gt_1', 'select', { other: 'Y' }]],
      ['B ', ['_gt_1', 'select', { other: 'X' }]],
      ['B ', ['_gt_1', 'select', { other: 'Y' }]],
    ]);
  });

  it('bounds the product of derive variants', () => {
    const template = 't`' + '${derive(a ? "A" : "B")}'.repeat(10) + '`';
    expect(() => extractMessageTemplates(template, resolve)).toThrow(/1000/);
  });

  it.each([
    't("not a template")',
    't`one`; t`two`',
    't(options)`Save`',
    't({ context: label })`Save`',
    't({ locale: "fr" })`Save`',
    't`${derive(status)}`',
    't`${derive(ok ? "yes" : label)}`',
    't`${n}`',
    't`${num(price, { style })}`',
    't`${plural(count, { manyy: "typo", other: "items" })}`',
    't`${plural(count, { one: "item" })}`',
    't`${plural(count, { other: label })}`',
    't`${plural(count, { other: `${count} items` })}`',
    't`${{ first, last }}`',
    't`${{ _gt_name: user.name }}`',
    't`${flag ? part`Hello` : part`Bye`}`',
    't`${num(derive("one"))}`',
    't`${[name]}`',
  ])('rejects %s', (input) => {
    expect(() => extractMessageTemplates(input, resolve)).toThrow();
  });
});

describe('taggedTemplateHashInjectionPass', () => {
  // The `t` tag of each fixture template becomes the tag under test.
  const FIXTURE_TAG = /^t(?=[`(])/;
  const forms: Record<
    string,
    [wrap: (template: string) => string, helpers: string, source: string]
  > = {
    t: [(template) => `${template};`, HELPERS, 'gt-react'],
    msg: [
      (template) => `${template.replace(FIXTURE_TAG, 'msg')};`,
      HELPERS,
      'gt-i18n',
    ],
    useGT: [
      (template) =>
        `export function Component() {\n  const t = useGT();\n  return ${template};\n}`,
      HOOK_HELPERS,
      'gt-react',
    ],
    getGT: [
      (template) =>
        `export async function load() {\n  const t = await getGT();\n  return ${template};\n}`,
      HOOK_HELPERS,
      'gt-next/server',
    ],
  };

  describe.each(Object.keys(forms))('fixture parity via %s', (form) => {
    it.each(wireFormatCases.map((testCase) => [testCase.name, testCase]))(
      '%s',
      async (_name, testCase) => {
        expect(testCase.template).toMatch(FIXTURE_TAG);
        const [wrap, helpers, source] = forms[form];
        const output = await compile(
          `${FIXTURE_VALUES}\n${wrap(testCase.template)}`,
          undefined,
          helpers,
          source
        );
        if (testCase.template.includes('derive(')) {
          // derive() values are resolved by the runtime, which hashes them.
          expect(output).toBeNull();
        } else {
          expect(injectedHashes(output)).toEqual([testCase.hash]);
        }
      }
    );
  });

  it('rewrites the tag into the options form', async () => {
    const save = hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' });
    const button = hashSource({
      source: 'Save',
      dataFormat: 'MESSAGE_TREE',
      context: 'button',
    });
    const greeting = hashSource({
      source: ['Hello ', ['name']],
      dataFormat: 'MESSAGE_TREE',
    });
    const output = await compile(
      "t`Save`;\nt({ context: 'button' })`Save`;\nt`Hello ${{ name }}`;"
    );
    expect(output).toContain(`t({ $_hash: "${save}" })\`Save\``);
    expect(output).toContain(
      `t({ context: 'button', $_hash: "${button}" })\`Save\``
    );
    expect(output).toContain(
      `t({ $_hash: "${greeting}" })\`Hello \${{ name }}\``
    );
  });

  it('rewrites a msg tag and leaves a msg literal call untouched', async () => {
    const save = hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' });
    const output = await compile("msg`Save`;\nmsg('Save');");
    expect(output).toContain(`msg({ $_hash: "${save}" })\`Save\``);
    expect(output).toContain("msg('Save');");
    expect(await compile("msg('Save');")).toBeNull();
  });

  it.each([
    ['a variable with two keys', 't`Hello ${{ name, other }}`;'],
    ['an options variable', 't(options)`Save`;'],
    ['a dynamic context', 't({ context: label })`Save`;'],
    ['an unsupported option', "t({ $_hash: 'custom' })`Save`;"],
    ['a locale option', "t({ locale: 'fr' })`Save`;"],
    ['a __proto__ variable', 't`Hello ${{ __proto__: name }}`;'],
    ['a __proto__ branch', "t`${select({ role }, { __proto__: 'x' })}`;"],
    ['a dynamic branch', 't`${plural({ count }, { other: label })}`;'],
    ['a dynamic message option', 't`${num({ n }, { style: code })}`;'],
    ['a placeholder variable', 'const role = derive(admin);\nt`Role ${role}`;'],
    ['an object variable', 'const vars = { name };\nt`Hi ${vars}`;'],
    [
      'an aliased helper',
      "const many = plural;\nt`${many({ count }, { other: '#' })}`;",
    ],
    ['a conditional fragment', 't`${flag ? part`a` : part`b`}`;'],
    [
      'a branch template literal with values',
      't`${plural({ count }, { other: `from ${name}` })}`;',
    ],
    ['n outside a plural', 't`${n} items`;'],
    [
      'a fragment read from a local object',
      'const fragments = { greeting: part`Hi ${{ name }}!` };\nt`Hi ${fragments.greeting}`;',
    ],
    [
      'a fragment read through a computed literal key',
      "const f = { ['greeting']: part`Hello` };\nt`${f.greeting}`;",
    ],
    [
      'a fragment read after a sibling property of the same object',
      "const f = { plain: '', greeting: part`Hello` };\nt`${flag ? f.plain : f.greeting}`;",
    ],
    [
      'a fragment assigned from an inner scope',
      "let v = '';\n{\n  const fragment = part`Hello`;\n  v = fragment;\n}\nt`${v}`;",
    ],
    [
      'an aliased n',
      'const c = n;\nt`${plural({ count }, { other: part`${c} items` })}`;',
    ],
    [
      'an object assigned to a destructured variable',
      'let { value } = input;\nvalue = { name };\nt`Hi ${value}`;',
    ],
    [
      'an unnamed plural value that holds a { name: value } object',
      "const vars = { count };\nt`${plural(vars, { other: 'x' })}`;",
    ],
    ['an unnamed date value written as an object', 't`${date({ ...due })}`;'],
    // Values whose shape Babel cannot see: an object is a named variable at
    // runtime, so guessing an unnamed one would miss the catalog entry.
    [
      'a parameter passed to a helper',
      "function label(value: { count: number }) {\n  return t`${plural(value, { other: 'items' })}`;\n}",
    ],
    [
      'a plain parameter',
      'function hi(name: string) {\n  return t`Hi ${name}`;\n}',
    ],
    [
      'a call result passed to a helper',
      'const values = () => ({ count: 2 });\nt`Count: ${num(values())}`;',
    ],
    ['a call result', 't`Hi ${getName()}`;'],
    [
      'a destructured value',
      "const { value } = { value: { name: 'Ada' } };\nt`Hi ${value}`;",
    ],
    [
      'a fragment read through an alias of a local object',
      'const fragments = { greeting: part`Hello` };\nconst alias = fragments;\nt`${alias.greeting}`;',
    ],
    [
      'a mutated property',
      "const box = { value: '' };\nbox.value = { name: 'Ada' };\nt`Hi ${box.value}`;",
    ],
    ['an undeclared value', 't`Hi ${user}`;'],
    // A loop declaration has no initializer, but holds each item.
    [
      'a for-of loop variable',
      "for (const item of [{ name: 'Ada' }]) {\n  t`Hi ${item}`;\n}",
    ],
    [
      'a for-await-of loop variable',
      'async function f() {\n  for await (const item of items) {\n    t`Hi ${item}`;\n  }\n}',
    ],
    // Logical assignments return an operand, not a computed primitive.
    [
      'an object from ??=',
      "let value;\nvalue ??= { name: 'Ada' };\nt`Hi ${value}`;",
    ],
    [
      'an object from ||= in the hole',
      "let value = '';\nt`Hi ${(value ||= { name: 'Ada' })}`;",
    ],
    [
      'a value assigned by a loop',
      "let item = '';\nfor (item of items) {}\nt`Hi ${item}`;",
    ],
    [
      'a variable a direct eval can assign',
      "let value = 'Ada';\neval(code);\nt`Hi ${value}`;",
    ],
  ])('leaves templates with %s untouched', async (_name, body) => {
    expect(await compile(body)).toBeNull();
  });

  it.each([
    ['a reassigned t', 'let t = useGT();\nt = other;\nt`Save`;'],
    ['a destructured t', 'const [t] = useGT();\nt`Save`;'],
  ])('leaves a useGT() tag with %s untouched', async (_name, body) => {
    expect(await compile(body, undefined, HOOK_HELPERS)).toBeNull();
  });

  it.each([
    [
      'a branch',
      "const one = part`# item`;\nt`${plural({ count }, { one, other: '# items' })}`;",
    ],
    [
      'a mutated fragment',
      "const fragment = part`Before`;\nfragment.strings = ['After'];\nt`${fragment}`;",
    ],
  ])(
    'leaves a part`...` referenced by identifier in %s to the runtime',
    async (_name, body) => {
      expect(await compile(body)).toBeNull();
    }
  );

  // Each level reads the one before twice, so the unbudgeted search doubles per level.
  const sharedChain = (depth: number) =>
    Array.from(
      { length: depth },
      (_, i) => `const v${i + 1} = flag ? v${i} : v${i};`
    ).join('\n');

  it('hashes a value behind a short chain of shared aliases', async () => {
    const output = await compile(
      `const v0 = 'plain';\n${sharedChain(4)}\nt\`Hi \${v4}\`;`
    );
    expect(injectedHashes(output)).toHaveLength(1);
  });

  it('leaves a value behind a long chain of shared aliases to the runtime', async () => {
    const output = await compile(
      `const v0 = 'plain';\n${sharedChain(20)}\nt\`Hi \${v20}\`;`
    );
    expect(output).toBeNull();
  });

  it.each([
    ['a literal', "t`Hi ${'Ada'}`;"],
    ['a template literal', 't`Hi ${`${first} ${last}`}`;'],
    ['an operator result', 't`Total ${price * count}`;'],
    ['a negated value', 't`Is ${!flag}`;'],
    [
      'a local variable whose every value is primitive',
      "let label = 'a';\nlabel += suffix;\nlabel = flag ? 'b' : label;\nt`Hi ${label}`;",
    ],
    [
      'a local Date passed to date()',
      'const due = new Date(0);\nt`Due ${date(due)}`;',
    ],
    ['undefined', 't`Hi ${undefined}`;'],
    [
      'a for-in key, always a string',
      'for (const key in labels) {\n  t`Key ${key}`;\n}',
    ],
    ['a primitive from ??=', "let label;\nlabel ??= 'Guest';\nt`Hi ${label}`;"],
  ])('hashes %s as an unnamed value', async (_name, body) => {
    expect(injectedHashes(await compile(body))).toHaveLength(1);
  });

  it.each([
    [
      'currency',
      "t`${num({ p }, { style: 'currency', currency: code() })}`;",
      [['p', 'number', 'currency']],
    ],
    [
      'timeZone',
      "t`${date({ d }, { style: 'medium', timeZone: zone })}`;",
      [['d', 'date', 'medium']],
    ],
    [
      'timeZone on time()',
      "t`${time({ s }, { style: 'short', timeZone: `${zone}` })}`;",
      [['s', 'time', 'short']],
    ],
    [
      // Formatting context never reaches the tree; the runtime checks it.
      'or literal maximumFractionDigits',
      't`${num({ n }, { maximumFractionDigits: digits() })}${num({ n }, { maximumFractionDigits: 1 })}`;',
      [
        ['n', 'number'],
        ['n', 'number'],
      ],
    ],
  ])(
    'hashes a template with a dynamic %s like a literal one',
    async (_name, body, source) => {
      expect(injectedHashes(await compile(body))).toEqual([
        hashSource({ source, dataFormat: 'MESSAGE_TREE' }),
      ]);
    }
  );

  it('skips only a template with a reserved variable name', async () => {
    const output = await compile('t`Hi ${{ _gt_user }}`;\nt`Save`;');
    expect(injectedHashes(output)).toEqual([
      hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' }),
    ]);
  });

  it('skips templates when compileTimeHash is false', async () => {
    expect(await compile('t`Save`;', { compileTimeHash: false })).toBeNull();
  });

  it.each([
    ['i18next', "import { t } from 'i18next';\nt`Save`;"],
    ['a compat entry', "import { t } from 'gt-react/compat';\nt`Save`;"],
    ['no import', 't`Save`;'],
    [
      'no import next to a hook from a GT entry',
      "import { useGT } from 'gt-react';\nconst gt = useGT();\nt`Save`;",
    ],
  ])('leaves a t tag from %s untouched', async (_name, code) => {
    expect(await transformWithPlugin(undefined, code)).toBeNull();
  });
});
