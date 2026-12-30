import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { readBloodMessages } from '../../parse/readBloodMessages.js';
import { generateCatalog, header } from '../catalog.js';
import { writeCatalog } from '../compile.js';
import { chooseLocales, distribution } from '../distribution.js';
import { literal } from '../render.js';

let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'gt-blood-'));
  vi.spyOn(process, 'cwd').mockReturnValue(root);
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

async function fromSource(code: string) {
  writeFileSync(path.join(root, 'ui.blood'), code);
  return readBloodMessages();
}

async function field(source: string, name = 'title') {
  const messages = await fromSource(`@derive(gt.Messages)
pub struct Screen {
  ${name}: str = "${source}"
}`);
  const hash = messages[0]!.update.metadata.hash!;
  return (tree?: unknown, strict = false) =>
    generateCatalog(
      messages,
      'en',
      new Map([['es', tree === undefined ? {} : { [hash]: tree }]]),
      strict
    );
}

describe('Blood catalogs', () => {
  it('keeps identifiers typed and preserves source formatting', async () => {
    const build = await field(
      'Hello {name} {price, number, ::currency/USD .00} {created, date, ::yMMMd} {time, time, ::HHmm}'
    );
    const code = build();
    expect(code).toContain('name: str, price: f64, created: i64, time: i64');
    expect(code).toContain('needs { gt.Intl }');
    expect(code).toContain('::currency/USD .00');
    expect(code).toContain('::yMMMd');
    expect(code).toContain('::HHmm');
  });
  it('checks locale plural categories and keeps the source fallback grammatical', async () => {
    const build = await field('{n, plural, one {# book} other {# books}}');
    expect(build()).toContain('gt.plural("en", values.n, false)');
    expect(() =>
      build(
        [['n', 'plural', { one: [0, ' libro'], other: [0, ' libros'] }]],
        true
      )
    ).toThrow('many');
    expect(
      build(
        [
          [
            'n',
            'plural',
            { one: [0, ' libro'], many: [0, ' libros'], other: [0, ' libros'] },
          ],
        ],
        true
      )
    ).toContain('gt.plural("es"');
  });
  it('saturates plural offsets at the smallest integer', async () => {
    const build = await field('{n, plural, offset:1 other {# others}}');
    expect(build()).toContain('values.n.saturating_sub(1i64)');
  });
  it.each(['number', 'number, integer'])(
    'preserves i64 precision for %s shared with a plural',
    async (format) => {
      const build = await field(
        `{n, ${format}} → {n, plural, other {# files}}`
      );
      const code = build();
      expect(code).toContain('n: i64');
      expect(code.match(/gt\.integer\("en", values\.n\)/g)).toHaveLength(2);
      expect(code).not.toContain('values.n.to_f64()');
    }
  );
  it('keeps explicit formatting on an integer shared with a plural', async () => {
    const build = await field(
      '{n, number, ::group-off} → {n, plural, other {# files}}'
    );
    const code = build();
    expect(code).toContain(
      'gt.integer("en", values.n, "::.### rounding-mode-half-up group-off")'
    );
    expect(code).not.toContain('values.n.to_f64()');
  });
  it('uses GT number defaults and requires a currency code', async () => {
    const build = await field('{n, number, integer} {m, number, ::unit/meter}');
    expect(build()).toContain('::precision-integer rounding-mode-half-up');
    expect(build()).toContain(
      '::measure-unit/length-meter .### rounding-mode-half-up'
    );
    const missing = await field('{n, number, currency}');
    expect(() => missing()).toThrow('::currency/USD');
  });
  it.each([
    ['group-off', '.### rounding-mode-half-up group-off'],
    ['integer-width/*000', '.### rounding-mode-half-up integer-width/+000'],
    ['scientific', 'scientific .### rounding-mode-half-up'],
    ['group-off .00000', '.00000 rounding-mode-half-up group-off'],
    ['@@@', '@@@ rounding-mode-half-up'],
    ['compact-short', 'compact-short rounding-mode-half-up'],
    ['currency/USD', 'currency/USD rounding-mode-half-up'],
    [
      '%x100 group-off',
      'percent scale/100 precision-integer rounding-mode-half-up group-off',
    ],
    [
      'unit/kilometer-per-hour',
      'measure-unit/length-kilometer per-measure-unit/duration-hour .### rounding-mode-half-up',
    ],
  ])('preserves GT precision for ::%s', async (input, expected) => {
    const build = await field(`{n, number, ::${input}}`);
    expect(build()).toContain(`"::${expected}"`);
  });
  it('keeps source plural rules for pending templates', async () => {
    const build = await field('{n, plural, one {Book} other {Books}}');
    const seed = [['n', 'plural', { one: 'Book', other: 'Books' }]];
    const code = build(seed);
    expect(code).toContain('gt.plural("en"');
    expect(code).not.toContain('gt.plural("es"');
    expect(() => build(seed, true)).toThrow('many');
  });
  it.each([false, true])(
    'uses the target locale when valid plural wording is unchanged (strict=%s)',
    async (strict) => {
      const messages = await fromSource(
        '@derive(gt.Messages) struct Example { storage: str = "{n, plural, one {# GB} other {# GB}}" }'
      );
      const { source, metadata } = messages[0]!.update;
      const catalogs = new Map([
        ['de', { [metadata.hash!]: structuredClone(source) }],
      ]);
      const embedded = generateCatalog(messages, 'en', catalogs, strict);
      expect(embedded).toContain('gt.integer("de", values.n)');
      const packs = distribution(messages, { mode: 'packs' });
      const packed = generateCatalog(
        messages,
        'en',
        catalogs,
        strict,
        undefined,
        packs
      );
      expect(packed).toContain('gt.integer(m.locale, values.n)');
      expect(packed).toContain('translations/packs/de/common.gtpack');
    }
  );
  it('uses the canonical language for formatting aliased locales', async () => {
    const items = await fromSource(
      '@derive(gt.Messages) struct Example { cost: str = "{n, number}" }'
    );
    const key = items[0]!.update.metadata.hash!;
    const code = generateCatalog(
      items,
      'en',
      new Map([['shop', { [key]: ['Preis ', ['n', 'number']] }]]),
      true,
      { shop: { code: 'de', nativeName: 'Deutsch' } }
    );
    expect(code).toContain('gt.number("de"');
    expect(code).toContain('native_name: "Deutsch"');
    expect(code).toContain('key == "de"');
  });
  it('rejects a missing record in strict mode', async () => {
    const build = await field('Welcome');
    expect(build()).toContain('_ => "Welcome"');
    expect(() => build(undefined, true)).toThrow(
      /ui.blood:3.*Missing es translation/
    );
  });
  it('rejects malformed trees even outside strict mode', async () => {
    const build = await field('Welcome');
    expect(() => build({ invalid: 1 })).toThrow('Invalid es message tree');
    expect(() => build([['variable']])).toThrow('translation');
  });
  it('rejects deleted arguments and moved tag boundaries', async () => {
    const build = await field('Open <link>{name}</link>');
    expect(() => build([['link', 'tag', 'abrir']])).toThrow(/missing/);
    expect(() => build([['name'], ['link', 'tag', 'abrir']])).toThrow(
      /translation/
    );
    const good = build([['link', 'tag', [['name']]], ' abrir']);
    expect(good).toContain('-> gt.Rich');
    expect(good).toContain('out.push(values.name)');
  });
  it('quotes remote text and only interpolates source arguments', async () => {
    const build = await field('Hi {name}');
    const code = build(['"${panic()} $x\n\\', ['name']]);
    expect(code).toContain('\\"$${panic()} $$x\\u{a}\\\\${values.name}');
    expect(() => literal('\ud800')).toThrow(/Unicode/);
  });
  it('compiles finite inline variants once and emits static rich runs', async () => {
    const messages = await fromSource(`
t"Archive"
t"Archive"
t"Delete"
@derive(gt.Messages) struct Rich { guide: str = "Read <link>this</link>." }
t"\${t.derive(if flag { "Archive" } else { "Delete" })}"
`);
    const code = generateCatalog(
      messages,
      'en',
      new Map([
        ['ar', {}],
        ['zh-Hant', {}],
        ['zh', {}],
      ])
    );
    expect(code.match(/"Archive" => gt_inline/g)).toHaveLength(1);
    expect(code).toContain('"Delete" => gt_inline');
    expect(code.match(/priv fn gt_inline_/g)).toHaveLength(2);
    expect(code).toContain('gt.from_runs');
    expect(code).toContain('tags: ["link"]');
    expect(code).toContain('lang == "ar"');
    expect(code.indexOf('key == "zh-hant"')).toBeLessThan(
      code.indexOf('key == "zh"')
    );
  });
  it('rejects conflicting field types and generated names', async () => {
    const types = await field('{n} {n, number}');
    expect(() => types()).toThrow(/text and a numeric/);
    const names = await field('Bad', 'locale');
    expect(() => names()).toThrow(/reserved/);
    const invalid = await field('{namespace}');
    expect(() => invalid()).toThrow(/identifier/);
  });
});

describe('Blood file writes', () => {
  it('avoids changes in check mode and when current', () => {
    const file = path.join(root, 'gt_generated.blood');
    const source = header + '\nnamespace t\n';
    expect(() => writeCatalog(file, source, true)).toThrow(/out of date/);
    expect(readdirSync(root)).toEqual([]);
    expect(writeCatalog(file, source, false)).toBe(true);
    const inode = statSync(file).ino;
    expect(writeCatalog(file, source, false)).toBe(false);
    expect(statSync(file).ino).toBe(inode);
    expect(writeCatalog(file, source, true)).toBe(false);
    expect(() => writeCatalog(file, source + 'x', true)).toThrow(/out of date/);
    expect(readFileSync(file, 'utf8')).toBe(source);
    expect(writeCatalog(file, source + 'x', false)).toBe(true);
    expect(readdirSync(root)).toEqual(['gt_generated.blood']);
  });
  it('recognizes its own output after Git converts line endings', () => {
    const file = path.join(root, 'gt_generated.blood');
    const source = header + '\nnamespace t\n';
    writeFileSync(file, source.replaceAll('\n', '\r\n'));
    expect(writeCatalog(file, source, true)).toBe(false);
    expect(writeCatalog(file, source + 'x', false)).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe(source + 'x');
  });
  it('protects handwritten files', () => {
    const file = path.join(root, 'gt_generated.blood');
    writeFileSync(file, 'namespace handwritten');
    expect(() => writeCatalog(file, 'generated', false)).toThrow(/handwritten/);
    expect(readFileSync(file, 'utf8')).toBe('namespace handwritten');
  });
});

describe('Blood catalog scopes', () => {
  it('exposes one scoped API for named, rich and inline messages', async () => {
    const messages = await fromSource(`@derive(gt.Messages) struct Dialog {
      help: str = "Read <guide>{topic}</guide>"
      header: str = "Welcome"
    }
    t"Hello, $name!"`);
    const code = generateCatalog(messages, 'en', new Map([['es', {}]]));
    expect(code.match(/^namespace .+$/gm)).toEqual(['namespace t']);
    expect(code).toContain('pub fn header() -> str needs { Intl }');
    expect(code).toContain(
      'pub fn help(values: Args_help) -> gt.Rich needs { Intl }'
    );
    expect(code).toContain('pub fn help_links<Msg: std.Clone>');
    expect(code).toContain('priv struct Catalog');
    expect(code).toContain('pub bundle Intl = { Locale.App, gt.Intl }');
    expect(code).toContain('pub fn set_locale(code: str) needs { Intl }');
    expect(code).toContain('gt_index(resolve(gt.system_locale()))');
    expect(code).toContain('std.cell.Cell.new(2u64)');
    expect(code).not.toContain('pub layer Packs');
  });

  it.each(['bindings', 'text'])(
    'qualifies a rich message shadowed by the local %s',
    async (name) => {
      const build = await field('Read <guide>{topic}</guide>', name);
      expect(build()).toContain(
        `let text = t.${name}(topic: move bindings.topic)`
      );
    }
  );

  it.each([
    'num',
    'Ordinal',
    'Packs',
    'set_locale',
    'gt_current',
    'Args_help',
    'begin',
  ])('rejects collisions with the generated t namespace: %s', async (id) => {
    const build = await field('Hello', id);
    expect(() => build()).toThrow(/reserved/);
  });

  it('preserves the configured locale order and permits a source-only build', () => {
    const locales = ['es', 'de', 'zh'];
    expect(
      chooseLocales({ locales, blood: { locales: ['zh', 'es'] } })
    ).toEqual(['es', 'zh']);
    expect(chooseLocales({ locales, blood: { locales: [] } })).toEqual([]);
    expect(() =>
      chooseLocales({ locales, blood: { locales: ['fr'] } })
    ).toThrow(/fr/);
    expect(() => distribution([], { chunks: { home: ['*.blood'] } })).toThrow(
      /packs/
    );
    expect(() =>
      distribution([], { mode: 'packs', chunks: { common: ['*.blood'] } })
    ).toThrow(/reserved/);
  });

  it('uses the source locale directly without a mutable provider or system lookup', async () => {
    const messages = await fromSource(
      '@derive(gt.Messages) struct App { title: str = "Title" } t"Name: $user"'
    );
    const code = generateCatalog(messages, 'ar', new Map());
    expect(code).toContain('pub bundle Intl = { gt.Intl }');
    expect(code).toContain(
      'pub fn locale() -> str needs { Intl } { default_locale() }'
    );
    expect(code).toContain(
      'gt_field_title(Catalog { locale: default_locale() })'
    );
    expect(code).toContain(
      'gt_render_tag(Catalog { locale: default_locale() }, b)'
    );
    expect(code).toContain('priv struct Slot { text: str = "" }');
    expect(code).toContain(
      'pub fn is_rtl() -> bool needs { Intl } {\n    true'
    );
    expect(code).not.toMatch(
      /gt_label|Locale\.App|gt_current|gt_index|gt\.system_locale|gt\.fold_locale|std\.cell/
    );
  });

  it('assigns one owner per hash, hoisting shared and ambiguous messages', async () => {
    writeFileSync(path.join(root, 'inbox.blood'), 't"Shared" t"Inbox"');
    writeFileSync(path.join(root, 'both.blood'), 't"Two"');
    const messages = await fromSource('t"Shared" t"Menu"');
    expect(messages).toHaveLength(5);
    const packs = distribution(messages, {
      mode: 'packs',
      chunks: {
        inbox: ['inbox.blood', 'both.blood'],
        menu: ['ui.blood', 'both.blood'],
      },
    })!;
    for (const m of messages) {
      const expected =
        m.source === 'Inbox' || m.source === 'Menu'
          ? m.source.toLowerCase()
          : 'common';
      expect(packs.features.get(m.update.metadata.hash!)).toBe(
        packs.builder.feature(expected)
      );
    }
  });

  it('borrows packed leaves and checks all actions and formatted arguments', async () => {
    const messages = await fromSource(`@derive(gt.Messages) struct Shop {
  item: str = "Buy <item>{title}</item> for {cost, number}"
}`);
    const hash = messages[0]!.update.metadata.hash!;
    const packs = distribution(messages, { mode: 'packs' });
    const tree = [
      'Comprar ',
      ['item', 'tag', [['title']]],
      ' por ',
      ['cost', 'number'],
    ];
    const code = generateCatalog(
      messages,
      'en',
      new Map([['es', { [hash]: tree }]]),
      true,
      undefined,
      packs
    );
    expect(code).toContain('title: str, cost: f64, item: Msg');
    expect(code).toContain('out.push(m.packs.view_text(');
    expect(code).toContain(
      'pub layer Packs(m: view Catalog): Locale needs { Locale }'
    );
    expect(code).toContain('pub fn catalog(code: str) -> Catalog');
    expect(code).toContain('else { Locale.with(i, f) }');
    expect(code).not.toContain('Comprar');
  });
});

describe('Blood interpolators', () => {
  it('combines a typed choice and value in a single GT message, independent of local names', async () => {
    const messages = await fromSource(
      [
        'fn summary(name: str,n: i64) -> str needs { t.Intl } {',
        ' t"$name, you have ${t.Plural { n, one: t.part"${t.COUNT} file", other: t.part"${t.COUNT} files" }}."',
        '}',
        'fn other(user: str,k: i64) -> str needs { t.Intl } {',
        ' t"$user, you have ${t.Plural { other: t.part"${t.COUNT} files", n: k, one: t.part"${t.COUNT} file" }}."',
        '}',
      ].join('\n')
    );
    expect(messages).toHaveLength(2);
    expect(messages[0]!.update.metadata.hash).toBe(
      messages[1]!.update.metadata.hash
    );
    expect(messages[0]!.update.source).toEqual([
      ['v0'],
      ', you have ',
      ['v1', 'plural', { one: [0, ' file'], other: [0, ' files'] }],
      '.',
    ]);
    const output = generateCatalog(messages, 'en', new Map());
    expect(output.match(/priv fn gt_inline_/g)).toHaveLength(1);
    expect(output).toContain(
      'v0: b.first.text.clone(), v1: b.rest[0].quantity'
    );
    expect(output).toContain(
      'Builder.finish(move b: Builder) -> str needs { Intl }'
    );
  });

  it('keeps plain tags on the direct lookup path under the same provider', async () => {
    const messages = await fromSource(
      [
        'fn first() { t"Save" }',
        'fn second() { t"Save" }',
        'fn third(t: Widget) { t.text("ignored") }',
        'fn fourth() { other.t"No" }',
      ].join('\n')
    );
    expect(messages.map((m) => m.source)).toEqual(['Save', 'Save']);
    const output = generateCatalog(messages, 'en', new Map());
    expect(output.match(/priv fn gt_inline_/g)).toHaveLength(1);
    expect(output).toContain('priv fn gt_label(m: Catalog, value: str)');
    expect(output).toContain('pub fn Builder.lit(mut b: Builder, value: str)');
    expect(output).not.toContain('struct Slot');
    expect(output).not.toContain('Builder.step');
    expect(output).toContain(
      'Builder.finish(move b: Builder) -> str needs { Intl }'
    );
  });
});

describe('Scoped message compilation', () => {
  it('keeps fixed formats and runtime values on the native Blood string API', async () => {
    const messages = await fromSource(
      [
        't"$name: ${t.derive(if paid { "Paid" } else { "Owed" })} ${t.currency(cost, "USD")}"',
        't"${t.num(rate, "percent")} ${t.unit(length, "meter")}"',
        't"${t.date(stamp, "full")} ${t.time(stamp, "short")}"',
      ].join('\n')
    );
    const code = generateCatalog(messages, 'en', new Map());
    expect(code).toContain('pub fn currency(value: f64, code: str)');
    expect(code).toContain('pub fn unit(value: f64, unit: str)');
    expect(code).toContain('pub fn num(value: f64, style: str = "")');
    expect(code).toContain('pub fn date(value: i64, style: str = "")');
    expect(code).toContain('pub fn time(value: i64, style: str = "")');
    expect(code).toContain('pub fn derive(value: str) -> Derived');
    expect(code).toContain('impl<Place> Part<Place> for str');
    expect(code).toContain('v0: str, v1: f64');
  });
  it('keeps two numeric signatures and local format choices for shared GT hashes', async () => {
    const messages = await fromSource(
      [
        't"${t.Plural { n, one: " item", other: " items" }}"',
        't"${t.Fractional { n: kg, other: " items", one: " item" }}"',
        't"Price ${t.currency(price, "EUR")}"',
        't"Price ${t.currency(price, "JPY")}"',
        't"Price ${t.currency(order.value, "EUR")}"',
      ].join('\n')
    );
    expect(new Set(messages.map((m) => m.update.metadata.hash)).size).toBe(2);
    const code = generateCatalog(messages, 'en', new Map());
    expect(code.match(/priv fn gt_inline_/g)).toHaveLength(4);
    expect(code).toContain('gt.plural_fractional("en", values.v0)');
    expect(code).toContain('gt.plural("en", values.v0, false)');
    expect(code).toContain('::currency/EUR');
    expect(code).toContain('::currency/JPY');
    expect(code).not.toContain('pub struct Fragment');
  });
  it('keeps one renderer and hash for a complete plural and its inline record', async () => {
    const messages = await fromSource(
      [
        't.plural(n, one: "A file", other: t.part"${t.COUNT} files")',
        't"${t.Plural { n, other: t.part"${t.COUNT} files", one: "A file" }}"',
      ].join('\n')
    );
    expect(messages).toHaveLength(2);
    expect(messages[0]!.update.metadata.hash).toEqual(
      messages[1]!.update.metadata.hash
    );
    expect(messages[0]!.tag!.key).toEqual(messages[1]!.tag!.key);
    const code = generateCatalog(messages, 'en', new Map());
    expect(code.match(/priv fn gt_inline_/g)).toHaveLength(1);
    expect(code).toContain('pub fn plural');
    expect(code).toContain('pub struct Plural');
    expect(code).toContain('pub const COUNT: Count');
    expect(code).toContain(
      'priv struct Slot { text: str = "", quantity: i64 = 0 }'
    );
    expect(code).not.toContain('fn present(');
    expect(code).toContain('impl Part<Fragment> for Count');
    expect(code).not.toContain('impl Part<Builder> for Count');
  });
  it('omits the fragment builder and unused forms for plain plural calls', async () => {
    const messages = await fromSource(
      't.plural(total, one: "File", other: "Files")'
    );
    const code = generateCatalog(messages, 'en', new Map());
    expect(code).toContain('pub fn plural(n: i64, value: Forms)');
    expect(code).toContain('one: str = ""');
    expect(code).toContain('other: str\n}');
    expect(code).not.toMatch(
      /struct Fragment|struct Plural|const COUNT|fn ordinal|fn fractional/
    );
  });
  it('shares the renderer for equivalent literal and fragment branches', async () => {
    const messages = await fromSource(
      [
        't"${t.Plural { n, one: "+", other: "++" }}"',
        't"${t.Plural { n, one: t.part"+", other: "++" }}"',
      ].join('\n')
    );
    expect(messages[0]!.update.metadata.hash).toEqual(
      messages[1]!.update.metadata.hash
    );
    const code = generateCatalog(messages, 'en', new Map());
    expect(code.match(/priv fn gt_inline_/g)).toHaveLength(1);
    expect(code).toContain('b.fragment(value.data.state)');
    expect(code).not.toContain('tokens: Vec<str>');
  });
  it('compiles scoped rich actions and nested, typed branch values', async () => {
    const messages = await fromSource(
      [
        '@derive(gt.Messages) pub struct Screens { help: str = "See <guide>{who}</guide>" }',
        't"${t.Plural { n, eq_neg_3: "Offline", other: t.part"$name ${t.Ordinal { n: rank, other: t.part"${t.COUNT}th" }}" }}"',
      ].join('\n')
    );
    const code = generateCatalog(messages, 'en', new Map());
    expect(code).toContain('pub fn help_links<Msg: std.Clone>');
    expect(code).toContain('pub fn t.part.begin(');
    expect(code).toContain('v0: i64, v1: str, v2: i64');
    expect(code).toContain('eq_neg_3: B0 = gt_absent<B0>()');
    expect(code).toContain('B0: Branch + Discard = str');
    expect(code).toContain('pub fn Fragment.lit(mut f: Fragment, value: str)');
    expect(code).toContain('priv trait Branch');
    expect(code).toContain('impl Branch for str');
    expect(code).toContain('impl Branch for Fragment');
    expect(code).toContain('if Branch.present(value.eq_neg_3)');
    expect(code).toContain('fn present(value: Self) -> bool');
    expect(code).toContain('gt.plural("en", values.v2, true)');
    expect(code).toContain('if values.v0 == -3i64');
  });
});
