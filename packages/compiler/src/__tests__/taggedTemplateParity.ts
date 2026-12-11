import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parse } from '@babel/parser';
import traverse from '@babel/traverse';
import generate from '@babel/generator';
import { injectTaggedTemplateHash } from '../transform/injection/injectTaggedTemplateHash';
import {
  findPinnedHashes,
  findTemplateHashes,
  type MessageHead,
} from '../transform/chunk-translations/findHashes';

/**
 * Why gt-next's SWC pass leaves a template unhashed that Babel may hash: its
 * deliberately narrower scope. `in` is a template both must treat alike.
 */
type Scope =
  | 'in'
  | 'imported-t'
  | 'msg-other-source'
  | 'let-or-var-t'
  | 'useGT-other-source'
  | 'helper-other-gt-source'
  | 'duplicate-branch-key'
  | 'lone-surrogate'
  | 'identifier-value'
  | 'intl-options';

export type Sample = {
  name: string;
  source: string;
  /** The scope of each message and each site (a function holding messages). */
  sites: { start: number; end: number; scope: Scope; message: boolean }[];
};

/** A hashed template's message head: what the build reads from a `t` the SWC pass marks. */
export type Template = { hash: string | null; head: MessageHead | null };

/** Each tagged template's injected hash and message head, in source order, and the output. */
export function runBabel(source: string): {
  templates: Template[];
  starts: number[];
  ends: number[];
  code: string;
} {
  const ast = parse(source, { sourceType: 'module', plugins: ['jsx'] });
  const templates: Template[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  traverse(ast, {
    TaggedTemplateExpression(path) {
      const { quasis, expressions } = path.node.quasi;
      const template: Template = {
        hash: null,
        head: { text: quasis[0].value.cooked!, open: expressions.length > 0 },
      };
      starts.push(path.node.start!);
      ends.push(path.node.end!);
      templates.push(template);
      injectTaggedTemplateHash(path, (hash) => (template.hash = hash));
    },
  });
  const { code } = generate(ast);
  return { templates, starts, ends, code };
}

/**
 * Sets the head the build reads for each hashed template the SWC pass marks,
 * and null for the others, once the build finds every hash it wrote, or throws.
 */
function attachHeads(templates: Template[], code: string): void {
  const found = findTemplateHashes(code);
  const all = [...found.map(([hash]) => hash), ...findPinnedHashes(code)];
  const hashed = templates.filter((template) => template.hash);
  if (
    all.sort().join() !==
    hashed
      .map((t) => t.hash)
      .sort()
      .join()
  ) {
    throw new Error(
      `the build found ${JSON.stringify(all)} for ${JSON.stringify(hashed)} in:\n${code}`
    );
  }
  const heads = new Map(found);
  for (const template of templates) {
    template.head = (template.hash && heads.get(template.hash)) || null;
  }
}

/** A template's scope: its innermost message's own, else its site's. */
function scopeAt(sample: Sample, start: number): Scope {
  const ranges = sample.sites
    .filter((site) => site.start <= start && start < site.end)
    .sort((a, b) => a.end - a.start - (b.end - b.start));
  const message = ranges.find((range) => range.message)?.scope ?? 'in';
  if (message !== 'in') return message;
  return ranges.find((range) => !range.message)?.scope ?? 'in';
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let r = Math.imul(a ^ (a >>> 15), 1 | a);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const HELPERS = [
  'plural',
  'ordinal',
  'select',
  'num',
  'date',
  'time',
  'part',
  'n',
  'derive',
] as const;
type Helper = (typeof HELPERS)[number];

const RUST_SOURCES = ['gt-next', 'gt-next/server', 'gt-i18n'];

/** The values the SWC pass proves primitives: those that read no binding. */
const RUST_PRIMITIVES = [
  "'a'",
  '1',
  'true',
  'null',
  'undefined',
  '-1',
  '10n',
  '`tpl`',
  'count + 1',
  'typeof x',
  '!x',
  'k = 3',
  'k += 1',
  'new Date()',
  'new Date(x)',
  'void 0',
];

/** Module-level values that every sample ends with; the fixture stores them once. */
export const MODULE_VALUES = `const first = 'Ada', count = 2, price = 9.5, flag = true, nothing = null, big = 10n;
const due = new Date(0), label = \`n\${count}\`, alias = count, pick = flag ? first : 'x';
const objv = { a: 1 }, fnv = () => 'x', re = /x/;
const { dx } = objv, [ax] = [1];
let k = 1;
k = 2;
k += 'a';
k++;
let u;
u = 'x';
let m = 'a';
m ??= 'b';
let o = 1;
let c1 = 'a', c2 = c1;
c1 = c2;
var v = 'v';
var w = 'w';
var w = {};
var w2 = {};
var w2 = 'w';
const shadowed = 'x';
export function setO() {
  o = {};
}`;

const PRIMITIVE_NAMES = [
  'first',
  'count',
  'price',
  'flag',
  'nothing',
  'big',
  'due',
  'label',
  'alias',
  'pick',
  'k',
  'u',
  'm',
  'c1',
  'c2',
  'v',
];
const OTHER_NAMES = [
  'objv',
  'fnv',
  're',
  'dx',
  'ax',
  'o',
  'w',
  'w2',
  'x',
  'props',
];

const TEXT = [
  'Hello',
  'world',
  ' ',
  ', ',
  '!',
  'Save',
  'items',
  '\\n',
  '\\t',
  '\\`',
  '\\${',
  '\\\\',
  '$',
  '{',
  '}',
  '{name}',
  '#',
  "'",
  "''",
  '"',
  '|',
  '<b>',
  '</b>',
  'é',
  'é',
  '中文',
  'مرحبا',
  '‏',
  '‮',
  '👋',
  '\\u{1F600}',
  '\\uD83D\\uDE00',
  '\\x41',
  '\\x01',
  '\\x7f',
  '\\0',
  '\\u2028',
  ' ',
  ' ',
  '\n',
  '\r\n',
  '\t',
  '  ',
  '\\\r\n',
  '\\\n',
  '\r',
  '\\r',
  '\u2029',
  '\ufeff',
  '\\u{10FFFF}',
  '\\uFEFF',
  '\\uDBFF\\uDFFF',
  '\\v\\b\\f',
  "\\'",
  '\\"',
  '\\{',
  '\\a',
];

const OPTION_TEXT = [
  "'\\x41'",
  '"\\u{1F600}"',
  "'\\r\\n'",
  "'button'",
  "''",
  '`menu`',
  '"ünï"',
  "'a\\nb'",
  "'👋'",
  "'{x}'",
  '`a${count}`',
  'first',
];

const BRANCH_KEYS: [code: string, key: string | undefined][] = [
  ['one', 'one'],
  ['other', 'other'],
  ['few', 'few'],
  ['zero', 'zero'],
  ['two', 'two'],
  ['many', 'many'],
  ["'other'", 'other'],
  ["'=0'", '=0'],
  ["'=1'", '=1'],
  ["'=-1'", '=-1'],
  ["'=01'", '=01'],
  ["'=9007199254740992'", '=9007199254740992'],
  ["'admin'", 'admin'],
  ['admin', 'admin'],
  ["'ü'", 'ü'],
  ["'😀'", '😀'],
  ["'ﬀ'", 'ﬀ'],
  ["'a b'", 'a b'],
  ["'_gt_1'", '_gt_1'],
  ['0', '0'],
  ['1', '1'],
  ['1.5', '1.5'],
  ['0x1', '1'],
  ['1e3', '1000'],
  ["'1'", '1'],
  ['\\u0061dmin', 'admin'],
  ["'\\u{1F600}'", '😀'],
  ['1n', undefined],
  ['1e21', '1e+21'],
  ['1_000', '1000'],
  ['0.0', '0'],
  ['.5', '0.5'],
  ['1e-7', '1e-7'],
  ['[first]', undefined],
  ['__proto__', undefined],
  ["'__proto__'", undefined],
];

const NUM_OPTIONS = [
  "{ style: 'currency', currency: 'USD' }",
  "{ style: 'currency', currency }",
  "{ style: 'percent' }",
  "{ 'style': `percent` }",
  "{ style: 'unit', unit: 'kilometer-per-hour' }",
  "{ style: 'unit', unit: 'Meter' }",
  "{ style: 'unit' }",
  "{ unit: 'meter' }",
  "{ style: 'decimal' }",
  '{ maximumFractionDigits: 2 }',
  "{ notation: 'compact', compactDisplay: 'short' }",
  '{ minimumFractionDigits: x }',
  '{ style: x }',
  "{ style: 'currency', style: 'percent' }",
  '{ useGrouping: false }',
  '{ ...objv }',
  "{ style: 'scientific' }",
  "{ style: 'unit', unit: 'furlong' }",
  "{ style: 'unit', unit: 'meter-per-second-per-second' }",
  "{ style: 'unit', unit: 'a--b' }",
  "{ style: 'unit', unit: 'meter-' }",
  "{ style: 'unit', unit: 'percent', unitDisplay: 'long' }",
  "{ style: 'unit', unit: 'liter-per-kilometer' }",
  "{ style: 'percent', unit: 'meter' }",
  "{ currencyDisplay: 'code', style: 'currency' }",
  "{ style: 'currency', maximumFractionDigits: x }",
  '{}',
  'objv',
];

const DATE_OPTIONS = [
  "{ style: 'short' }",
  "{ style: 'full' }",
  "{ style: 'medium', timeZone: 'UTC' }",
  "{ style: 'long', month: 'long' }",
  "{ dateStyle: 'short' }",
  "{ year: 'numeric', month: 'long', day: '2-digit' }",
  "{ month: 'narrow' }",
  "{ weekday: 'long', era: 'short' }",
  "{ hour: 'numeric', minute: '2-digit' }",
  '{ timeZone: x }',
  "{ month: 'bogus' }",
  '{ fractionalSecondDigits: 2 }',
  '{ fractionalSecondDigits: 4 }',
  "{ day: 'numeric', dayPeriod: 'short' }",
  "{ dayPeriod: 'long', day: 'numeric' }",
  "{ timeZoneName: 'shortOffset' }",
  "{ hour12: true, hour: 'numeric' }",
  "{ calendar: 'gregory' }",
  '{ year: 2 }',
  "{ second: '2-digit', minute: 'numeric' }",
  "{ style: 'short', timeZone }",
  '{ hour12: true }',
  "{ year: 'numeric', hour: 'numeric' }",
  "{ style: 'short', year: 'numeric' }",
  "{ style: 'Short' }",
  "{ timeZoneName: 'longGeneric', hourCycle: 'h23' }",
  "{ era: 'long', weekday: 'narrow', year: '2-digit', month: '2-digit' }",
  '{}',
];

const MAX_CHARS = [
  '0',
  '-0',
  '5',
  '-5',
  '12',
  '1e3',
  '1e21',
  '1.5',
  '0x10',
  '9007199254740993',
  '-(5)',
  'count',
  "'5'",
];

/** Each code point at an edge of a White_Space or Pattern_Syntax run, which end ICU argument names. */
const BOUNDARY_EDGES = (() => {
  const boundary = (point: number) =>
    /[\p{White_Space}\p{Pattern_Syntax}]/u.test(String.fromCodePoint(point));
  const edges: number[] = [];
  for (let point = 0x20; point < 0x10000; point++) {
    if (boundary(point) !== boundary(point - 1)) edges.push(point - 1, point);
  }
  return edges.filter((point) => point < 0xd800 || point >= 0xe000);
})();

type Imports = {
  /** Local name of each helper, with whether the SWC pass reads it. */
  helpers: Map<Helper, { local: string; rust: boolean }>;
  msgScope: Scope;
};

class Generator {
  rand: () => number;
  /** The scopes of the messages being generated, innermost last. */
  stack: Set<Scope>[] = [new Set()];
  /** Each message by its placeholder index, with its scope. */
  generated: { code: string; scope: Scope }[] = [];
  name = 't';
  imports!: Imports;

  get scopes() {
    return this.stack[this.stack.length - 1];
  }

  constructor(seed: number) {
    this.rand = mulberry32(seed);
  }

  int(n: number) {
    return Math.floor(this.rand() * n);
  }
  chance(p: number) {
    return this.rand() < p;
  }
  pick<T>(list: readonly T[]): T {
    return list[this.int(list.length)];
  }
  /** Calls one of `choices`, each as likely as its weight. */
  weighted<T>(choices: [weight: number, choice: () => T][]): T {
    let roll = this.rand() * choices.reduce((sum, [w]) => sum + w, 0);
    for (const [weight, choice] of choices) {
      if ((roll -= weight) < 0) return choice();
    }
    return choices[0][1]();
  }

  helper(name: Helper): string {
    const helper = this.imports.helpers.get(name);
    if (!helper) return name;
    if (!helper.rust && name !== 'derive') {
      this.scopes.add('helper-other-gt-source');
    }
    return helper.local;
  }

  /** A string literal holding a random character, escaped, between letters: probes name and key validity. */
  oddName(): [code: string, key: string] {
    const point = this.pick([
      () => this.pick(BOUNDARY_EDGES),
      () => this.pick(BOUNDARY_EDGES),
      () => 0x21 + this.int(0x3100 - 0x21),
      () => 0xfb00 + this.int(0x500),
      () => 0x10000 + this.int(0x20000),
    ])();
    const valid = point >= 0xd800 && point < 0xe000 ? 0xe000 : point;
    const [before, after] = [this.pick(['a', '']), this.pick(['b', ''])];
    return [
      `'${before}\\u{${valid.toString(16)}}${after}'`,
      before + String.fromCodePoint(valid) + after,
    ];
  }

  text(tagged = true): string {
    let out = '';
    for (let i = this.int(4); i > 0; i--) {
      const piece = this.pick(TEXT);
      out += out.endsWith('$') && piece.startsWith('{') ? `\\${piece}` : piece;
    }
    if (this.chance(0.005)) {
      out += '\\uD800';
      this.scopes.add('lone-surrogate');
    }
    if (tagged && this.chance(0.003)) out += '\\unicode';
    return out;
  }

  template(depth: number, inPlural: boolean): string {
    let out = '`' + this.text();
    for (let i = this.int(depth > 1 ? 2 : 4); i > 0; i--) {
      out += '${' + this.hole(depth, inPlural) + '}' + this.text();
    }
    return out + '`';
  }

  primitive(): string {
    return this.pick([
      () => this.pick(PRIMITIVE_NAMES),
      () => this.pick(["'a'", '1', 'true', 'null', 'undefined', '-1', '10n']),
      () => '`tpl`',
      () => 'count + 1',
      () => 'typeof x',
      () => '!x',
      () => 'flag ? first : count',
      () => 'flag ? first : objv',
      () => 'x ?? first',
      () => 'first || count',
      () => '(x, first)',
      () => 'k = 3',
      () => 'k += 1',
      () => 'k = objv',
      () => 'm ??= first',
      () => 'm ||= x',
      () => '(m) &&= count',
      () => 'new Date()',
      () => 'new Date(x)',
      () => 'new Map()',
      () => 're',
      () => '/re/',
      () => 'void 0',
    ])();
  }

  other(): string {
    return this.pick([
      () => this.pick(OTHER_NAMES),
      () => 'props.name',
      () => 'x.y.z',
      () => 'fnv()',
      () => '[1]',
      () => '(() => 1)',
      () => 'this',
      () => `${this.helper('derive')}(x)`,
      () => `${this.helper('derive')}(first)`,
      () => 'x?.y',
    ])();
  }

  value(): string {
    return this.chance(0.85) ? this.primitive() : this.other();
  }

  /** A value the passes must prove a primitive; the SWC pass reads no binding. */
  proven(): string {
    const value = this.value();
    if (!RUST_PRIMITIVES.includes(value)) this.scopes.add('identifier-value');
    return value;
  }

  /** A template written as is, with its own scope. */
  inline(code: string, scope: Scope): string {
    this.generated.push({ code, scope });
    return `\u0001${this.generated.length - 1}\u0001`;
  }

  variable(): string {
    return this.weighted([
      [6, () => `{ ${this.pick(PRIMITIVE_NAMES)} }`],
      [
        6,
        () =>
          `{ ${this.pick(['name', 'who', 'ünï', 'a1', '$x', '_gt_1', 'π'])}: ${this.value()} }`,
      ],
      [
        3,
        () =>
          `{ ${this.pick(["'name'", "'a b'", "'x.y'", "'_gt_2'", '"#"', "'😀'", '0', '7', "'other'"])}: ${this.value()} }`,
      ],
      [3, () => `{ ${this.oddName()[0]}: ${this.value()} }`],
      [1, () => `{ [first]: ${this.value()} }`],
      [1, () => '{ ...objv }'],
      [1, () => `{ a: 1, b: 2 }`],
      [1, () => '{}'],
      [5, () => this.proven()],
    ]);
  }

  branches(inPlural: boolean, depth: number): string {
    const props: string[] = [];
    const seen = new Set<string>();
    const odd = this.chance(0.15);
    for (let i = this.int(4) + (this.chance(0.9) ? 1 : 0); i > 0; i--) {
      const [code, key] = odd ? this.oddName() : this.pick(BRANCH_KEYS);
      if (code.includes('__proto__') && seen.has('__proto__')) continue;
      seen.add(code.includes('__proto__') ? '__proto__' : '');
      if (key !== undefined) {
        if (seen.has(key)) this.scopes.add('duplicate-branch-key');
        seen.add(key);
      }
      if (/^[a-z_]+$/.test(code) && this.chance(0.03)) {
        props.push(code);
        continue;
      }
      const value = this.weighted([
        [8, () => this.branchText()],
        [
          4,
          () => `${this.helper('part')}${this.template(depth + 1, inPlural)}`,
        ],
        [1, () => '`a${count}`'],
        [1, () => 'first'],
        [1, () => this.hole(depth + 1, inPlural)],
      ]);
      props.push(`${code}: ${value}`);
    }
    if (this.chance(0.03)) props.push('...objv');
    if (this.chance(0.02)) props.push("one() { return 'x'; }");
    return `{ ${props.join(', ')} }`;
  }

  branchText(): string {
    if (this.chance(0.01)) {
      this.scopes.add('lone-surrogate');
      return "'\\uD800'";
    }
    return (
      this.pick([
        "'a'",
        '"b"',
        "'it\\'s'",
        "'#'",
        "'# items'",
        "'{x}'",
        "'😀'",
        "''",
        '`x`',
        "'<b>#</b>'",
        "'ü\\n'",
        null,
      ]) ?? `\`${this.text(false)}\``
    );
  }

  hole(depth: number, inPlural: boolean): string {
    const roll = this.int(100);
    if (roll < 22) return this.variable();
    if (roll < 42) return this.proven();
    if (roll < 60 && depth < 3) {
      const helper = this.pick(['plural', 'ordinal', 'select'] as const);
      const args = [this.variable(), this.branches(helper !== 'select', depth)];
      if (this.chance(0.03)) args.pop();
      if (this.chance(0.02)) args.push('x');
      return `${this.helper(helper)}(${args.join(', ')})`;
    }
    if (roll < 76) {
      const helper = this.pick(['num', 'date', 'time'] as const);
      const args = [
        helper === 'num'
          ? this.pick([
              'price',
              '{ price }',
              '{ amount: price }',
              'count',
              'x',
              '1',
            ])
          : this.pick(['due', '{ due }', '{ when: due }', 'x', 'new Date()']),
      ];
      if (!args[0].startsWith('{') && !RUST_PRIMITIVES.includes(args[0])) {
        this.scopes.add('identifier-value');
      }
      if (this.chance(0.6)) {
        args.push(this.pick(helper === 'num' ? NUM_OPTIONS : DATE_OPTIONS));
      }
      if (this.chance(0.02)) args.push('{}');
      if (this.chance(0.02)) args.length = 0;
      if (args.length > 1) this.scopes.add('intl-options');
      if (this.chance(0.01)) return `${this.helper(helper)}(...items)`;
      return `${this.helper(helper)}(${args.join(', ')})`;
    }
    if (roll < 84 && depth < 3) {
      return `${this.helper('part')}${this.template(depth + 1, inPlural)}`;
    }
    if (roll < 92) return this.helper('n');
    if (roll < 95) return this.message(this.name);
    return this.other();
  }

  options(): string {
    const props: string[] = [];
    for (let i = this.int(4); i > 0; i--) {
      props.push(
        this.weighted([
          [6, () => `context: ${this.pick(OPTION_TEXT)}`],
          [4, () => `maxChars: ${this.pick(MAX_CHARS)}`],
          [
            3,
            () =>
              `requiresReview: ${this.pick(['true', 'false', 'flag', '!0'])}`,
          ],
          [1, () => this.pick(['$id: "x"', '$context: "c"', 'id: "x"'])],
          [
            1,
            () =>
              this.pick(["'context': 'c'", '[first]: 1', '...objv', 'context']),
          ],
        ])
      );
    }
    return `{ ${props.join(', ')} }`;
  }

  /** A tag call with `name`: t`...` or t(options)`...`. */
  message(name: string): string {
    this.stack.push(new Set());
    const code = this.messageCode(name);
    const [scope = 'in'] = this.stack.pop()!;
    this.generated.push({ code, scope });
    return `\u0001${this.generated.length - 1}\u0001`;
  }

  messageCode(name: string): string {
    const tag = this.weighted([
      [5, () => name],
      [5, () => `${name}(${this.options()})`],
      [1, () => `(${name})`],
      [0.3, () => `${name}(${this.options()}, x)`],
      [0.3, () => `${name}()`],
    ]);
    if (this.chance(0.01)) {
      this.scopes.add('lone-surrogate');
      return `${name}({ context: '\\uD800' })${this.template(0, false)}`;
    }
    return tag + this.template(0, false);
  }

  /** Several messages of one tag, as one expression. */
  messages(name: string): string {
    const list = Array.from({ length: 1 + this.int(3) }, () =>
      this.message(name)
    );
    return this.pick([
      () => `[${list.join(', ')}]`,
      () => `<p title={${list[0]}}>{${list.slice(1).join('}{') || "'x'"}}</p>`,
      () => `items.map((item) => ${list.join(' + ')})`,
    ])();
  }

  generate(index: number): Sample {
    const sources = (rust: number) =>
      this.chance(rust)
        ? this.pick(RUST_SOURCES)
        : this.pick(['gt-react', 'gt-node', 'gt-tanstack-start']);
    const bySource = new Map<string, string[]>();
    const add = (source: string, specifier: string) =>
      bySource.set(source, [...(bySource.get(source) ?? []), specifier]);
    const helpers: Imports['helpers'] = new Map();
    for (const helper of HELPERS) {
      if (this.chance(0.03)) continue;
      const source = sources(0.92);
      const local = this.chance(0.1) ? `${helper}Alias` : helper;
      helpers.set(helper, { local, rust: RUST_SOURCES.includes(source) });
      add(source, local === helper ? helper : `${helper} as ${local}`);
    }
    const hookSource = this.chance(0.85) ? 'gt-next' : sources(0.6);
    const hook = this.chance(0.2) ? 'useTranslations' : 'useGT';
    add(hookSource, hook === 'useGT' ? 'useGT' : `useGT as ${hook}`);
    add('gt-react', 'useGT as useReactGT');
    add('gt-next/server', 'getGT');
    const msgSource = this.pick(['gt-react', 'gt-i18n', 'gt-node']);
    add(msgSource, 't as importedT, msg');
    if (this.chance(0.5)) add('gt-next', 'T');
    this.imports = {
      helpers,
      msgScope: RUST_SOURCES.includes(msgSource) ? 'in' : 'msg-other-source',
    };
    const hookScope: Scope = RUST_SOURCES.includes(hookSource)
      ? 'in'
      : 'useGT-other-source';

    let source = [...bySource]
      .map(
        ([from, names]) => `import { ${names.join(', ')} } from '${from}';\n`
      )
      .join('');
    source += "import { css, styled } from 'styled-components';\n";
    source += this.chance(0.05) ? "eval('');\n" : '';
    const sites: Sample['sites'] = [];
    // Expands message placeholders, recording each message's range.
    const expand = (code: string) => {
      for (const [i, piece] of code.split('\u0001').entries()) {
        if (i % 2 === 0) {
          source += piece;
          continue;
        }
        const { code: message, scope } = this.generated[Number(piece)];
        const start = source.length;
        expand(message);
        sites.push({ start, end: source.length, scope, message: true });
      }
    };
    for (let i = 0; i < 1 + this.int(4); i++) {
      this.generated = [];
      const [scope, code] = this.site(i, hook, hookScope);
      const start = source.length;
      expand(code + '\n');
      sites.push({ start, end: source.length, scope, message: false });
    }
    source += `${MODULE_VALUES}\n`;
    return { name: `sample-${index}`, source, sites };
  }

  site(i: number, hook: string, hookScope: Scope): [Scope, string] {
    const fn = `export function S${i}(props, x, items, obj)`;
    const name = (this.name = this.chance(0.15) ? 'tr' : 't');
    const call = this.pick([`${hook}()`, `${hook}('ns')`, `(${hook})()`]);
    return this.weighted<[Scope, string]>([
      [
        5,
        () => [
          hookScope,
          `${fn} {\n  const ${name} = ${call};\n  return ${this.messages(name)};\n}`,
        ],
      ],
      [
        2,
        () => [
          hookScope,
          `${fn} {\n  const ${name} = ${call};\n  var props = 'p';\n  var x = {};\n  var x = 'x';\n  return ${this.messages(name)};\n}`,
        ],
      ],
      [
        5,
        () => [
          hookScope,
          `${fn} {\n  const ${name} = ${call}, other = 1;\n  return ${this.messages(name)};\n}`,
        ],
      ],
      [
        5,
        () => [
          hookScope,
          `export const S${i} = (props, x, items) => {\n  const ${name} = ${call};\n  const inner = () => ${this.messages(name)};\n  return inner();\n};`,
        ],
      ],
      [
        5,
        () => [
          hookScope,
          `export class S${i} {\n  render(x, items) {\n    const ${name} = ${call};\n    return ${this.messages(name)};\n  }\n}`,
        ],
      ],
      [
        5,
        () => [
          hookScope,
          `${fn} {\n  const ${name} = ${call};\n  for (const item of items) return ${this.inline(`${name}\`\${item}\``, 'identifier-value')};\n  for (const key in obj) return ${this.inline(`${name}\`\${key}\``, 'identifier-value')};\n  return ${this.messages(name)};\n}`,
        ],
      ],
      [
        5,
        () => [
          hookScope,
          `${fn} {\n  const ${name} = ${call};\n  const shadowed = x;\n  const local = 'l';\n  return [${this.inline(`${name}\`\${shadowed}\``, 'identifier-value')}, ${this.inline(`${name}\`\${local}\``, 'identifier-value')}, ${this.messages(name)}];\n}`,
        ],
      ],
      [
        1,
        () => [
          hookScope,
          `${fn} {\n  const ${name} = ${call};\n  {\n    const ${name} = css;\n    return ${this.messages(name)};\n  }\n}`,
        ],
      ],
      [
        1,
        () => [
          hookScope,
          `${fn} {\n  const ${name} = ${call};\n  return [${name}\`a\`, (function inner(${name}) {\n    return ${this.messages(name)};\n  })(css)];\n}`,
        ],
      ],
      [
        1,
        () => [
          'in',
          `${fn} {\n  const ${name} = (s) => s;\n  return ${this.messages(name)};\n}`,
        ],
      ],
      [
        1,
        () => [
          'in',
          `export function S${i}(${name}, x, items) {\n  return ${this.messages(name)};\n}`,
        ],
      ],
      [
        1,
        () => [
          'in',
          `${fn} {\n  function ${hook}() {\n    return css;\n  }\n  const ${name} = ${hook}();\n  return ${this.messages(name)};\n}`,
        ],
      ],
      [
        1,
        () => [
          'in',
          `${fn} {\n  const ${name} = ${hook}?.();\n  return ${this.messages(name)};\n}`,
        ],
      ],
      [
        1,
        () => [
          'in',
          `${fn} {\n  return [styled.div${this.template(0, false)}, css${this.template(0, false)}, String.raw\`a\${x}\`];\n}`,
        ],
      ],
      [
        1,
        () => [
          'in',
          `export async function S${i}(props, x, items) {\n  const ${name} = await getGT();\n  return ${this.messages(name)};\n}`,
        ],
      ],
      [
        1,
        () => [
          'let-or-var-t',
          `${fn} {\n  ${this.pick(['let', 'var'])} ${name} = ${call};\n  return ${this.messages(name)};\n}`,
        ],
      ],
      [
        1,
        () => [
          'useGT-other-source',
          `${fn} {\n  const ${name} = useReactGT();\n  return ${this.messages(name)};\n}`,
        ],
      ],
      [
        1,
        () => [
          'imported-t',
          `export const S${i} = (x, items) => ${this.messages('importedT')};`,
        ],
      ],
      [
        1,
        () => [
          this.imports.msgScope,
          `export const S${i} = (x, items) => ${this.messages('msg')};`,
        ],
      ],
      // A t passed to a function of the same file, which follows it when every call passes one.
      [
        2,
        () => [
          hookScope,
          `const L${i} = { a: (${name}) => ${this.messages(name)}, k: 'x' };\n${fn} {\n  const ${name} = ${call};\n  return <p key={L${i}.k}>{L${i}.a(${name})}</p>;\n}`,
        ],
      ],
      [
        2,
        () => [
          hookScope,
          `const R${i} = [{ id: 'a', label: (${name}) => ${this.messages(name)} }, { id: 'b', label: (${name}) => ${this.messages(name)} }];\n${fn} {\n  const ${name} = ${call};\n  return R${i}.map((row) => <li key={row.id}>{row.label(${name})}</li>);\n}`,
        ],
      ],
      [
        2,
        () => [
          hookScope,
          `function H${i}(${name}, x, items) {\n  return x ? H${i}(${name}, 0, items) : ${this.messages(name)};\n}\n${fn} {\n  const ${name} = ${call};\n  return H${i}(${name}, x, items);\n}`,
        ],
      ],
      [
        2,
        () => [
          hookScope,
          `function P${i}({ ${name}, x, items }) {\n  return <p>{${this.messages(name)}}</p>;\n}\n${fn} {\n  const ${name} = ${call};\n  return <P${i} ${name}={${name}} x={x} items={items} />;\n}`,
        ],
      ],
      [
        1,
        () => [
          'imported-t',
          `function H${i}(${name}, x, items) {\n  return ${this.messages(name)};\n}\nexport const S${i} = (x, items) => H${i}(importedT, x, items);`,
        ],
      ],
      [
        1,
        () => [
          'in',
          this.pick([
            () =>
              `function H${i}(${name}, x, items) {\n  return ${this.messages(name)};\n}\n${fn} {\n  const ${name} = ${call};\n  return [H${i}(${name}, x, items), H${i}(css, x, items)];\n}`,
            () =>
              `function H${i}(${name}, x, items) {\n  return ${this.messages(name)};\n}\nconst alias${i} = H${i};\n${fn} {\n  const ${name} = ${call};\n  return H${i}(${name}, x, items);\n}`,
            () =>
              `const L${i} = { a: (${name}) => ${this.messages(name)} };\n${fn} {\n  const ${name} = ${call};\n  return [L${i}.a(${name}), Object.keys(L${i})];\n}`,
            () =>
              `function P${i}({ ${name} }) {\n  return <p>{${this.messages(name)}}</p>;\n}\n${fn} {\n  const ${name} = ${call};\n  return <P${i} ${name}={${name}} {...props} />;\n}`,
          ])(),
        ],
      ],
      [
        1,
        () => [
          hookScope,
          `export const S${i} = function shadowed(x, items) {\n  const ${name} = ${call};\n  const shadowed = 'y';\n  return ${this.inline(`${name}\`\${shadowed}\``, 'identifier-value')};\n};`,
        ],
      ],
      [
        1,
        () => [
          hookScope,
          `export const S${i} = function shadowed(x, items) {\n  const ${name} = ${call};\n  {\n    const shadowed = 'y';\n    return ${this.inline(`${name}\`\${shadowed}\``, 'identifier-value')};\n  }\n};`,
        ],
      ],
    ]);
  }
}

const CURATED_HEADER = `import { useGT, plural, ordinal, select, num, date, time, part, n } from 'gt-next';
export function C(props, x, items, obj) {
  const t = useGT();
`;

/** Samples aimed at single values that random ones seldom hit; the fixture always keeps them. */
export function curatedSamples(): Sample[] {
  const edge = (point: number) => `a\\u{${point.toString(16)}}b`;
  const bodies: [name: string, body: string][] = [
    [
      'curated-boundary-names',
      BOUNDARY_EDGES.map((p) => `  t\`\${{ '${edge(p)}': first }}\`;`).join(
        '\n'
      ),
    ],
    [
      'curated-boundary-keys',
      BOUNDARY_EDGES.filter((_, i) => i % 3 === 0)
        .map(
          (p) =>
            `  t\`\${select({ first }, { '${edge(p)}': 'x', other: 'y' })}\`;`
        )
        .join('\n'),
    ],
    [
      'curated-key-order',
      "  t`${select({ first }, { 'ﬀ': 'a', '😀': 'b', 'z': 'c', 'é': 'd', '\\uFFFD': 'e', '\\u{10000}': 'f', other: 'g' })}`;\n" +
        "  t`${plural({ count }, { '=10': 'a', '=2': 'b', '=-1': 'c', zero: 'd', other: 'e' })}`;\n" +
        "  t`${plural({ count }, { '=0': 'a', other: 'b' })}`;\n  t`${plural({ count }, { '=00': 'a', other: 'b' })}`;\n" +
        "  t`${select({ first }, { __proto__: 'a', other: 'b' })}`;\n  t`${select({ first }, { '__proto__': 'a', other: 'b' })}`;\n" +
        "  t`${{ __proto__: first }}`;\n  t`${{ '__proto__': first }}`;\n  t`${select({ __proto__: first }, { other: 'b' })}`;",
    ],
    [
      'curated-redeclared',
      "  var r1 = {};\n  var r1 = 'x';\n  var props = 'p';\n  function fd() {}\n  var fd = 'f';\n" +
        '  t`${r1}`;\n  t`${props}`;\n  t`${fd}`;',
    ],
    [
      'curated-shadowed-globals',
      '  {\n    class Date {}\n    t`${new Date()}`;\n  }\n  {\n    const undefined = {};\n    t`${undefined}`;\n  }\n' +
        '  t`${new Date()}`;\n  t`${undefined}`;\n  t`${void 0}`;',
    ],
  ];
  return [
    ...bodies.map(([name, body]) => [name, `${CURATED_HEADER}${body}\n}`]),
    ...CALLBACK_CASES.map(([name, body]) => [
      name,
      `${CALLBACK_HEADER}${body}`,
    ]),
  ].map(([name, source]) => ({
    name,
    source: `${source}\n${MODULE_VALUES}\n`,
    sites: [],
  }));
}

export const CALLBACK_HEADER = `import { useGT, getGT, msg } from 'gt-next';
import { css } from 'styled-components';
`;

/** A t passed to a function of its file: each case's templates, and whether both passes hash each. */
export const CALLBACK_CASES: [
  name: string,
  source: string,
  hashed: boolean[],
][] = [
  [
    'curated-callback-object-of-callbacks',
    `const labels = { a: (t) => t\`Shipped\`, b: (t) => t({ context: 'tab' })\`Pending\`, title: 'Orders' };
export function C() {
  const t = useGT();
  return <p title={labels.title}>{labels.a(t)}{labels.b(t)}</p>;
}`,
    [true, true],
  ],
  [
    'curated-callback-mapped-array',
    `const rows = [{ id: 'a', label: (t) => t\`Row A\` }, { id: 'b', label: (t) => t\`Row B\` }];
export function C() {
  const t = useGT();
  return rows.map((row, i) => <li key={row.id}>{row.label(t)}</li>);
}`,
    [true, true],
  ],
  [
    'curated-callback-helper',
    `function row(t, n) {
  return t\`Row \${{ n }}\`;
}
const twice = (t) => [row(t, 1), t\`Twice\`];
export async function C() {
  const t = await getGT();
  return [row(t, 1), twice(t)];
}
export function D() {
  const tr = useGT();
  return row(tr, 2);
}`,
    [true, true],
  ],
  [
    'curated-callback-recursion',
    `function deep(t, n) {
  return n ? deep(t, n - 1) : t\`Deep\`;
}
function ping(t, n) { return n ? pong(t, n - 1) : t\`Ping\`; }
function pong(t, n) { return n ? ping(t, n - 1) : t\`Pong\`; }
export function C() {
  const t = useGT();
  return [deep(t, 2), ping(t, 3)];
}`,
    [true, true, true],
  ],
  [
    'curated-callback-component-prop',
    `function Row({ t, label: l }) {
  return <p>{t\`Row\`}{l}</p>;
}
const Cell = ({ tr }) => tr\`Cell\`;
export function C(props) {
  const t = useGT();
  return <><Row t={t} label="x" /><Row {...props} t={t}>child</Row><Cell tr={t} /></>;
}`,
    [false, false],
  ],
  [
    'curated-callback-receives-another-function',
    `function row(t) { return t\`Row\`; }
export function C() {
  const t = useGT();
  return [row(t), row(css)];
}`,
    [false],
  ],
  [
    'curated-callback-exported',
    `export function row(t) { return t\`Row\`; }
export const cell = (t) => t\`Cell\`;
function other(t) { return t\`Other\`; }
export { other };
export function C() {
  const t = useGT();
  return [row(t), cell(t), other(t)];
}`,
    [false, false, false],
  ],
  [
    'curated-callback-stored',
    `function row(t) { return t\`Row\`; }
const copy = row;
const labels = { a: (t) => t\`A\` };
const all = [labels];
function cell(t) { return t\`Cell\`; }
register(cell);
const later = { b: (t) => t\`B\` };
export function C() {
  const t = useGT();
  later.b = (t) => t\`Other\`;
  return [row(t), copy(css), labels.a(t), cell(t), later.b(t)];
}`,
    [false, false, false, false, false],
  ],
  [
    'curated-callback-shadowed',
    `function row(t) {
  {
    const t = css;
    return t\`Inner\`;
  }
}
function cell(t) { return t\`Cell\`; }
export function C() {
  const t = useGT();
  {
    const t = css;
    return [row(t), cell(t)];
  }
}`,
    [false, false],
  ],
  [
    'curated-callback-reassigned',
    `function row(t) { t = css; return t\`Row\`; }
function cell(t) { var t; return t\`Cell\`; }
function other(t) { function t() {} return t\`Other\`; }
export function C() {
  const t = useGT();
  return [row(t), cell(t), other(t)];
}`,
    [false, false, false],
  ],
  [
    'curated-callback-object-unsafe',
    `const a = { f: (t) => t\`A\`, g: function () { return this.f(css); } };
const b = { f: (t) => t\`B\`, h: helper };
const c = { f: (t) => t\`C\` };
const d = { f: (t) => t\`D\`, ...extra };
export function C() {
  const t = useGT();
  return [a.f(t), b.f(t), b.h(), c.f(t), c.valueOf().f(css), d.f(t), use(c.f)];
}`,
    [false, false, false, false],
  ],
  [
    'curated-callback-array-unsafe',
    `const a = [{ f: (t) => t\`A\` }];
const b = [{ f: (t) => t\`B\` }];
const c = [{ f: (t) => t\`C\`, k: 1 }, { f: 'x' }];
export function C() {
  const t = useGT();
  a.map((item, i, all) => all[0].f(css));
  return [a.map((item) => item.f(t)), b.filter(Boolean).map((item) => item.f(t)), c.map((item) => item.k + item.f(t))];
}`,
    [false, false, false],
  ],
  [
    'curated-callback-call-shapes',
    `function row(t) { return t\`Row\`; }
function cell(t) { return t\`Cell\`; }
function item(a, t) { return t\`Item\`; }
const Row = ({ t }) => t\`Prop\`;
export function C(props, args) {
  const t = useGT();
  return [row?.(t), new cell(t), item(...args, t), <Row t={t} {...props} />];
}`,
    [false, false, false, false],
  ],
  [
    'curated-callback-named-function-expression',
    `const row = function self(t, n) { return n ? self(css, 0) : t\`Row\`; };
export function C() {
  const t = useGT();
  return row(t, 1);
}`,
    [false],
  ],
  [
    'curated-callback-evaluated',
    `function row(t) { eval('t = 1'); return t\`Row\`; }
export function C() {
  const t = useGT();
  return row(t);
}`,
    [false],
  ],
  [
    'curated-callback-property-key',
    `function show({ '1': tag }) { return tag\`Show\`; }
export function C() {
  const t = useGT();
  return show(css, t);
}`,
    [false],
  ],
  [
    'curated-callback-doubling-chain',
    `function h0(t, n) { return n ? h39(t, n - 1) : t\`Deep\`; }
${Array.from({ length: 39 }, (_, i) => `function h${i + 1}(t, n) { return [h${i}(t, n), h${i}(t, n)]; }`).join('\n')}
export function C() {
  const t = useGT();
  return h39(t, 1);
}`,
    [true],
  ],
  [
    'curated-callback-msg-argument',
    `function row(t) { return t\`Row\`; }
export function C() {
  return row(msg);
}`,
    [false],
  ],
];

/** `count` samples from `seed`; the same seed always gives the same samples. */
export function generateSamples(seed: number, count: number): Sample[] {
  const generator = new Generator(seed);
  return Array.from({ length: count }, (_, i) => {
    const sample = generator.generate(i);
    return { ...sample, name: `seed-${seed}-${i}` };
  });
}

const SWC_PLUGIN = path.resolve(__dirname, '../../../next/swc-plugin');
export const FIXTURE = path.resolve(
  __dirname,
  '../../../../test-fixtures/tagged-template-hashes.json'
);

type RustResult =
  | { hashes: (string | null)[]; code: string; error?: undefined }
  | { error: string };

/** Each source through gt-next's SWC pass, run by its ignored sample test. */
function runRust(sources: string[], crate = SWC_PLUGIN): RustResult[] {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-parity-'));
  const file = path.join(dir, 'samples.json');
  try {
    fs.writeFileSync(file, JSON.stringify(sources));
    execFileSync(
      'cargo',
      [
        'test',
        '--quiet',
        '--lib',
        'tagged_template_hash_samples',
        '--',
        '--ignored',
      ],
      {
        cwd: crate,
        env: { ...process.env, GT_TAGGED_TEMPLATE_SAMPLES: file },
        stdio: ['ignore', 'inherit', 'inherit'],
      }
    );
    return JSON.parse(fs.readFileSync(`${file}.out.json`, 'utf8'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export type FixtureCase = {
  name: string;
  /** The sample without the module values that end it. */
  source: string;
  hashes: (string | null)[];
  rust?: (string | null)[];
  divergence?: Scope[];
};

export type ParityReport = {
  samples: number;
  templates: number;
  inScope: { bothHashed: number; bothSkipped: number };
  /** Out-of-scope templates by category: Babel hashed or skipped them, Rust skipped all. */
  outOfScope: Partial<
    Record<Scope, { babelHashed: number; babelSkipped: number }>
  >;
  parseErrors: { name: string; side: string; error: string }[];
  failures: { name: string; problem: string; source: string }[];
  fixture: (FixtureCase & { signatures: Set<string> })[];
};

/** Runs every sample through both passes and compares hashes, skips and found heads. */
export function compareWithRust(
  samples: Sample[],
  crate = SWC_PLUGIN
): ParityReport {
  const report: ParityReport = {
    samples: samples.length,
    templates: 0,
    inScope: { bothHashed: 0, bothSkipped: 0 },
    outOfScope: {},
    parseErrors: [],
    failures: [],
    fixture: [],
  };
  const rust = runRust(
    samples.map((sample) => sample.source),
    crate
  );
  samples.forEach((sample, i) => {
    const fail = (problem: string) =>
      report.failures.push({
        name: sample.name,
        problem,
        source: sample.source,
      });
    let babel: ReturnType<typeof runBabel>;
    try {
      babel = runBabel(sample.source);
    } catch (error) {
      report.parseErrors.push({
        name: sample.name,
        side: 'babel',
        error: String(error),
      });
      return;
    }
    const result = rust[i];
    if (result.error !== undefined) {
      report.parseErrors.push({
        name: sample.name,
        side: 'rust',
        error: result.error,
      });
      return;
    }
    const rustTemplates = result.hashes.map((hash): Template => ({
      hash,
      head: null,
    }));
    try {
      attachHeads(rustTemplates, result.code);
    } catch (error) {
      return fail(String(error));
    }
    if (rustTemplates.length !== babel.templates.length) {
      return fail(
        `${rustTemplates.length} Rust templates, ${babel.templates.length} Babel templates`
      );
    }
    const expected: (string | null)[] = [];
    const divergence = new Set<Scope>();
    babel.templates.forEach((template, j) => {
      report.templates += 1;
      const scope = scopeAt(sample, babel.starts[j]);
      const got = rustTemplates[j];
      if (scope === 'in') {
        expected.push(template.hash);
        if (got.hash !== template.hash) {
          fail(`template ${j}: Babel ${template.hash}, Rust ${got.hash}`);
        } else if (
          got.head &&
          JSON.stringify(got.head) !== JSON.stringify(template.head)
        ) {
          fail(
            `template ${j}: build reads ${JSON.stringify(got.head)}, Babel ${JSON.stringify(template.head)}`
          );
        } else {
          report.inScope[template.hash ? 'bothHashed' : 'bothSkipped'] += 1;
        }
        return;
      }
      expected.push(null);
      if (got.hash !== null) {
        fail(
          `template ${j} (${scope}): Rust hashed ${got.hash}, out of its scope`
        );
      }
      const counts = (report.outOfScope[scope] ??= {
        babelHashed: 0,
        babelSkipped: 0,
      });
      if (template.hash) {
        counts.babelHashed += 1;
        divergence.add(scope);
      } else {
        counts.babelSkipped += 1;
      }
    });
    const hashes = babel.templates.map((template) => template.hash);
    // What each template is made of and how both passes treat it, for selectFixture.
    const signatures = new Set<string>();
    babel.templates.forEach((template, j) => {
      const outcome = `${scopeAt(sample, babel.starts[j])}/${template.hash ? 'hashed' : 'skipped'}`;
      signatures.add(outcome);
      const code = sample.source.slice(babel.starts[j], babel.ends[j]);
      for (const token of code.match(TOKENS) ?? []) {
        signatures.add(`${outcome}/${token}`);
      }
    });
    report.fixture.push({
      name: sample.name,
      source: sample.source.slice(0, -`${MODULE_VALUES}\n`.length),
      hashes,
      ...(divergence.size > 0 && {
        rust: expected,
        divergence: [...divergence],
      }),
      signatures,
    });
  });
  return report;
}

const TOKENS =
  /\\u\{[0-9a-f]+\}|\\u[0-9a-fA-F]{4}|\\x[0-9a-f]{2}|\\[^]|[\p{L}_$][\p{L}\p{N}_$]*|[0-9][\w.]*|\S/gu;

/** Greedily picks cases that cover the most signatures per byte, up to `budget` bytes of source. */
export function selectFixture(
  cases: ParityReport['fixture'],
  budget: number
): FixtureCase[] {
  let bytes = 0;
  const covered = new Set<string>();
  const picked: FixtureCase[] = [];
  const left = [...cases];
  for (const { signatures, ...testCase } of cases) {
    if (!testCase.name.startsWith('curated-')) continue;
    left.splice(
      left.findIndex((c) => c.name === testCase.name),
      1
    );
    signatures.forEach((signature) => covered.add(signature));
    picked.push(testCase);
  }
  while (bytes < budget && left.length > 0) {
    const gain = (c: (typeof left)[number]) =>
      [...c.signatures].filter((signature) => !covered.has(signature)).length /
      c.source.length;
    let best = 0;
    for (let i = 1; i < left.length; i++) {
      if (gain(left[i]) > gain(left[best])) best = i;
    }
    if (gain(left[best]) === 0) break;
    const [{ signatures, ...testCase }] = left.splice(best, 1);
    bytes += testCase.source.length;
    signatures.forEach((signature) => covered.add(signature));
    picked.push(testCase);
  }
  return picked;
}
