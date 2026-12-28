import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashSource } from 'generaltranslation/id';
import { hashMessageVariants } from 'generaltranslation/internal';
import { GT_PARSING_FLAGS_DEFAULT } from '../../../config/defaults.js';
import { collectFiles } from '../../../formats/files/collectFiles.js';
import type { Settings, TranslateFlags } from '../../../types/index.js';
import { createInlineUpdatesForLibrary } from '../../../translation/parse.js';
import { Libraries } from '../../../types/libraries.js';
import { readBloodMessages } from '../readBloodMessages.js';

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'gt-blood-'));
  vi.spyOn(process, 'cwd').mockReturnValue(root);
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

function write(file: string, code: string) {
  const target = path.join(root, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, code);
}

function inline(preserve = false) {
  return createInlineUpdatesForLibrary(
    Libraries.GT_BLOOD,
    undefined,
    true,
    { ...GT_PARSING_FLAGS_DEFAULT, includeSourceCodeContext: true },
    { conditionNames: [] },
    undefined,
    [],
    undefined,
    preserve
  );
}

describe('Blood message extraction', () => {
  it('reads UI and deferred messages, ignoring comments, tests and unrelated literals', async () => {
    write(
      'main.blood',
      String.raw`namespace demo
// messages.t(s.locale, "example")
const EXAMPLE: str = r#"messages.t(s.locale, "example")"#
test "in the source" { messages.msg("ignored") }
fn draw() {
    v.button("save", messages.t(get(a, b), "Save"), .Save)
    let msg = messages.msg("Save")
    let rich = messages.T(s.locale, "Click <link>here</link>.")
    let cost = messages.t(s.locale, "$$price is \"high\"")
    let raw = messages.t(s.locale, r#"This is "$literal""#)
}`
    );
    for (const file of [
      'gt_generated.blood',
      'main_tests.blood',
      'std/strings.blood',
      'tests/ignored.blood',
    ])
      write(file, 'messages.t(s.locale, variable)');
    const messages = await readBloodMessages();
    expect(
      messages.map(({ source, line, rich }) => [source, line, rich])
    ).toEqual([
      ['Save', 6, false],
      ['Save', 7, false],
      ['Click <link>here</link>.', 8, true],
      ['$price is "high"', 9, false],
      ['This is "$literal"', 10, false],
    ]);
    expect(messages[2]?.update.source).toEqual([
      'Click ',
      ['link', 'tag', 'here'],
      '.',
    ]);
    expect(messages[0]?.update).toEqual({
      source: 'Save',
      dataFormat: 'MESSAGE_TREE',
      metadata: {
        hash: hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' }),
        filePaths: ['main.blood'],
      },
    });
  });

  it('decodes escaped characters and indented block strings as Blood does', async () => {
    write(
      'escaped.blood',
      String.raw`messages.msg("\u{1F604} \x41")
messages.msg("""
    First
    Second
    """)`
    );
    expect((await readBloodMessages()).map((m) => m.source)).toEqual([
      '😄 A',
      'First\nSecond',
    ]);
  });

  it('separates escaped newlines from block indentation and preserves literal dollar signs', async () => {
    write(
      'lines.blood',
      [
        '/// messages.msg("example only")',
        'messages.t(lang, // this is the locale',
        '  """',
        '  Cost: $$total\\n  Paid',
        '  ',
        '  More: https://example.com',
        '  """)',
        'messages.msg("Use \\\\n to insert a newline.")',
        'messages.msg("$$${gt.derive(if paid { "10" } else { "20" })}")',
      ].join('\r\n')
    );
    expect((await readBloodMessages()).map((m) => m.source)).toEqual([
      'Cost: $total\n  Paid\n\nMore: https://example.com',
      'Use \\n to insert a newline.',
      '$10',
      '$20',
    ]);
  });

  it('supports nested literal conditions and nested interpolation in a match arm', async () => {
    write(
      'nested.blood',
      [
        'messages.msg(gt.derive(match mode {',
        '  .New => if empty { "Start" } else { "Continue" }',
        '  .Edit => "Edit ${gt.derive(if user { "name" } else { "title" })}"',
        '  _ => "Exit"',
        '}))',
      ].join('\n')
    );
    expect((await readBloodMessages()).map((m) => m.source)).toEqual([
      'Start',
      'Continue',
      'Edit name',
      'Edit title',
      'Exit',
    ]);
  });

  it('uses canonical message trees and GT hash metadata for typed fields', async () => {
    write(
      'labels.blood',
      `@derive(Copy, gt.Messages) pub struct Labels {
  @gt.Messages(context: "Toolbar", id: "title", max_chars: 42, requires_review: true)
  greeting: str = "Hello, {name}!",
  count: str = "{n, plural, one {# item} other {# items}}"
  pub welcome: str = "Click <link>here</link>."
}`
    );
    const messages = await readBloodMessages();
    expect(messages.map(({ name, rich }) => [name, rich])).toEqual([
      ['greeting', false],
      ['count', false],
      ['welcome', true],
    ]);
    const identity = {
      source: ['Hello, ', ['name'], '!'],
      dataFormat: 'MESSAGE_TREE',
      context: 'Toolbar',
      maxChars: 42,
      requiresReview: true,
    } as const;
    expect(messages[0]?.update).toEqual({
      dataFormat: 'MESSAGE_TREE',
      source: identity.source,
      metadata: {
        id: 'title',
        hash: hashSource(identity),
        context: 'Toolbar',
        maxChars: 42,
        requiresReview: true,
        filePaths: ['labels.blood'],
      },
    });
    expect(messages[1]?.update.source).toEqual([
      ['n', 'plural', { one: [0, ' item'], other: [0, ' items'] }],
    ]);
  });

  it('expands and links finite gt.derive variants, including combinations and match arms', async () => {
    write(
      'demo.blood',
      [
        'messages.t(s.locale, "Please ${gt.derive(if old { "archive" } else { "delete" })} ${gt.derive(match what { .File => "file", _ => "folder" })}.")',
        'messages.t(s.locale, gt.derive(if a { "Yes" } else if b { "No" } else { "Maybe" }))',
        'messages.msg(gt.derive(match which {',
        '    .A => "Home"',
        '    .B => { "End" }',
        '}))',
      ].join('\n')
    );
    const messages = await readBloodMessages();
    expect(messages.map(({ source }) => source)).toEqual([
      'Please archive file.',
      'Please archive folder.',
      'Please delete file.',
      'Please delete folder.',
      'Yes',
      'No',
      'Maybe',
      'Home',
      'End',
    ]);
    for (const group of [
      messages.slice(0, 4),
      messages.slice(4, 7),
      messages.slice(7),
    ]) {
      const hashes = group.map(({ update }) => update.metadata.hash!);
      expect(
        new Set(group.map(({ update }) => update.metadata.staticId))
      ).toEqual(new Set([hashMessageVariants(hashes)]));
    }
  });

  it('keeps path order, line numbers and context-specific hashes across batches', async () => {
    const files = Array.from({ length: 65 }, (_, i) => `screen_${i}.blood`);
    for (const file of files) {
      write(
        file,
        'namespace app\nmessages.msg("Save")\n\nmessages.t(\n  lang, "Save"\n)'
      );
    }
    write(
      'toolbar.blood',
      '@derive(gt.Messages) struct Labels { @gt.Messages(context: "Toolbar") save: str = "Save" }'
    );
    const result = await readBloodMessages();
    const plain = hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' });
    const toolbar = hashSource({
      source: 'Save',
      dataFormat: 'MESSAGE_TREE',
      context: 'Toolbar',
    });
    expect(
      result.map(({ file, line, update }) => [file, line, update.metadata.hash])
    ).toEqual([
      ...files.sort().flatMap((file) => [
        [file, 2, plain],
        [file, 4, plain],
      ]),
      ['toolbar.blood', 1, toolbar],
    ]);
    const { updates } = await inline();
    expect(updates.map(({ metadata }) => metadata.filePaths)).toEqual([
      files,
      ['toolbar.blood'],
    ]);
    expect(updates[0]?.metadata.sourceCode).toMatchObject({
      'screen_64.blood': [
        { target: 'messages.msg("Save")' },
        { target: 'messages.t(\n  lang, "Save"\n)' },
      ],
    });
  });

  it('preserves source locations and merges duplicate paths for upload', async () => {
    write('a.blood', 'fn draw() { messages.msg("Save") }');
    write('nested/b.blood', 'fn draw() { messages.t(locale, "Save") }');
    expect(
      (await readBloodMessages(['nested/**/*.blood'])).map((m) => m.file)
    ).toEqual(['nested/b.blood']);
    const result = await inline();
    expect(result.errors).toEqual([]);
    expect(result.updates).toHaveLength(1);
    expect(result.updates[0]?.metadata).toMatchObject({
      filePaths: ['a.blood', 'nested/b.blood'],
      sourceCode: {
        'a.blood': [{ target: 'fn draw() { messages.msg("Save") }' }],
        'nested/b.blood': [
          { target: 'fn draw() { messages.t(locale, "Save") }' },
        ],
      },
    });
    expect((await inline(true)).updates).toHaveLength(2);
  });

  it('collects message trees and field metadata for the GTJSON upload', async () => {
    write(
      'labels.blood',
      '@derive(gt.Messages) struct Copy { @gt.Messages(id: "hello", requires_review: true) greeting: str = "Hi {name}" }'
    );
    const result = await collectFiles(
      {} as TranslateFlags,
      {
        defaultLocale: 'en',
        locales: ['fr'],
        publish: false,
        files: {
          placeholderPaths: { gt: 'translations/[locale].json' },
          gtJson: { parsingFlags: GT_PARSING_FLAGS_DEFAULT },
        },
      } as Settings,
      Libraries.GT_BLOOD
    );
    const hash = hashSource({
      dataFormat: 'MESSAGE_TREE',
      source: ['Hi ', ['name']],
      requiresReview: true,
    });
    expect(result.inlineLibrary).toBe(Libraries.GT_BLOOD);
    expect(result.files).toHaveLength(1);
    expect(result.files[0]).toMatchObject({
      fileFormat: 'GTJSON',
      content: JSON.stringify({ [hash]: ['Hi ', ['name']] }),
      formatMetadata: {
        [hash]: {
          id: 'hello',
          dataFormat: 'MESSAGE_TREE',
          hash,
          filePaths: ['labels.blood'],
          requires_review: true,
        },
      },
    });
  });

  it.each([
    ['messages.t(locale, "<link>Open</link>")', 'Use messages.T'],
    ['messages.t(locale, "Hi \\$name")', 'Write $$'],
    ['messages.t(locale, "\\u{d800}")', 'Invalid escape'],
    ['messages.t(locale, "\\x80")', 'Invalid escape'],
    ['messages.t(locale, """inline""")', 'start with a newline'],
    ['messages.t(locale)', 'needs a locale and a message'],
    ['messages.msg(gt.derive(if flag { "ok" }))', 'dynamic expression'],
    [
      'messages.msg(gt.derive(match flag { true => "text".trim(), _ => "fallback" }))',
      'dynamic expression',
    ],
    ['messages.msg(gt.derive(match flag { => "text" }))', 'dynamic expression'],
    ['messages.msg("unclosed)', 'Unclosed Blood string'],
    ['messages.msg("<b>Open</b>")', 'Use messages.T'],
    ['messages.t(locale, variable)', 'dynamic expression'],
    ['messages.t(locale, "Hi $name")', 'dynamic expression'],
    ['messages.t(locale, "Hi ${profile.name}")', 'dynamic expression'],
    [
      'messages.msg(gt.derive(if b { "yes" } else { unknown }))',
      'dynamic expression',
    ],
    [
      'messages.msg(gt.derive(match b { .Yes => variable, _ => "no" }))',
      'dynamic expression',
    ],
    ['messages.T(locale, "<b>Open")', 'Invalid ICU'],
    ['messages.t(locale, "Hi {name}")', 'typed function'],
    [
      '@derive(gt.Messages) struct M { value: str = lookup() }',
      'literal default',
    ],
    [
      '@derive(gt.Messages) struct M { @gt.Messages(max_chars: 0) label: str = "Save" }',
      'positive integer',
    ],
    ['messages.msg("oops"', 'Missing )'],
  ])('reports the source of invalid input %s', async (code, reason) => {
    write('demo.blood', 'namespace app\n' + code);
    await expect(readBloodMessages()).rejects.toThrow(reason);
    expect((await inline()).errors).toEqual([
      expect.stringContaining('demo.blood (2:'),
    ]);
  });

  it('rejects duplicate generated function names across files', async () => {
    write('a.blood', '@derive(gt.Messages) struct A { title: str = "Save" }');
    write('b.blood', '@derive(gt.Messages) struct B { title: str = "Open" }');
    await expect(readBloodMessages()).rejects.toThrow(
      'Duplicate Blood message field "title"'
    );
  });
});

it('rejects fields that cannot compile before uploading updates', async () => {
  write(
    'bad.blood',
    `@derive(gt.Messages) struct Labels {
    cost: str = "{price, number, currency}"
    ambiguous: str = "{n} {n, number}"
    properties: str = "Reserved"
  }`
  );
  const result = await inline();
  expect(result.updates).toEqual([]);
  expect(result.errors.join('\n')).toMatch(/bad.blood:2.*::currency\/USD/);
  expect(result.errors.join('\n')).toContain('both text and a numeric');
  expect(result.errors.join('\n')).toContain('reserved by gt-blood');
});

describe('bound Blood translators', () => {
  it('ignores translator runtime helpers and block-local rebindings', async () => {
    write(
      'runtime.blood',
      `fn screen(t: messages.Translator) {
      t.load("common", bytes)
      t.pack_path("settings")
      t.has_pack("settings")
      t.language()
      t.is_rtl()
      t.properties()
      t.render(t.msg("Later"))
      for t in buttons { t.text("button") }
      if let t = widget() { t.text("widget") }
      if ready { let t = t.text("Ready"); t.text("shadowed") }
      match state {
        .Button(t) => t.text("shadowed")
        .Screen => t.text("Screen")
      }
      t.text("Home")
    }`
    );
    expect((await readBloodMessages()).map((m) => m.source)).toEqual([
      'Later',
      'Ready',
      'Screen',
      'Home',
    ]);
  });

  it('shares link handler names for literal templates and deduplicates regular and linked calls', async () => {
    write(
      'links.blood',
      `let t = messages.bind(locale)
      t.terms_links("Read <guide>this</guide>.", guide: .Help)
      t.notice_links("See <guide>{who}</guide>", who: name, guide: .Help)
      t.notice("See <guide>{who}</guide>", who: user.name)
      t.widget_links("<fn><user>{user}</user></fn> <user>again</user>", user: name, link_user: .User, link_fn: .Action)
      t.counted_links(n, one: "<one># post</one>", other: "<one># posts</one>", link_one: .Open)
    `
    );
    const items = await readBloodMessages();
    expect(items.map((m) => m.name)).toEqual([
      'terms',
      'notice',
      'widget',
      'counted',
    ]);
    expect(items.every((m) => m.rich)).toBe(true);
    expect(items[0]).toMatchObject({
      inline: 'format',
      source: 'Read <guide>this</guide>.',
    });
    expect(items[1]?.update.source).toEqual([
      'See ',
      ['guide', 'tag', [['who']]],
    ]);
    expect(items[3]).toMatchObject({
      inline: 'plural',
      branches: ['one', 'other'],
    });
  });

  it('follows lexical bindings, parameters, direct chains and nested interpolations', async () => {
    write(
      'main.blood',
      [
        'fn draw() {',
        '  let title = messages.bind(get(a, b)).text("Home")',
        '  title.text("not a translator")',
        '  let tr = messages.bind(s.locale)',
        '  tr.text("Save")',
        '  obj.tr.text("unrelated")',
        '  if admin { let tr = menu(); tr.text("shadowed") }',
        '  tr.rich("Read <a>more</a>")',
        '  tr.msg("Later")',
        '  let info = "Status ${tr.text("Ready")}"',
        '}',
        'fn widget(t: messages.Translator, menu: Menu) needs { gt.Intl } {',
        '  menu.text("not a message")',
        '  t.text("Next")',
        '  let t = button()',
        '  t.text("ignored")',
        '}',
        'fn other(tr: Button, t: Other) { tr.text("Other") t.text("Other") }',
        'fn last(messages: Other) { messages.t(locale, "ignored") messages.bind(locale).text("ignored") }',
        'messages.msg("Deferred")',
      ].join('\n')
    );
    const items = await readBloodMessages();
    expect(items.map((m) => m.source)).toEqual([
      'Home',
      'Save',
      'Read <a>more</a>',
      'Later',
      'Ready',
      'Next',
      'Deferred',
    ]);
    expect(items[2]?.rich).toBe(true);
    expect(items.filter((m) => m.deferred).map((m) => m.source)).toEqual([
      'Later',
      'Deferred',
    ]);
  });

  it('uses Blood match arms as a linked group of derived messages', async () => {
    write(
      'roles.blood',
      `fn title(tr: messages.Translator) {
      tr.select(match role {
        .Admin => "Admin",
        .Member => { "Member" }
      })
    }`
    );
    const items = await readBloodMessages();
    expect(items.map((item) => item.source)).toEqual(['Admin', 'Member']);
    const staticId = hashMessageVariants(
      items.map((item) => item.update.metadata.hash!)
    );
    expect(
      items.every((item) => item.update.metadata.staticId === staticId)
    ).toBe(true);
  });

  it('preserves typed declarations, infers inline formats and checks all named arguments', async () => {
    write(
      'home.blood',
      `@derive(gt.Messages) struct Header { greeting: str = "Hello, {name}!" }
      fn home() {
        let t = messages.bind(locale)
        t.greeting(name: user.name)
        t.total("Pay {price, number, ::currency/USD}", price: cost)
        t.visit("Read <a>{title}</a>", title: article(user, id))
      }`
    );
    const items = await readBloodMessages();
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({
      name: 'greeting',
      source: 'Hello, {name}!',
    });
    expect(items[0]?.inline).toBeUndefined();
    expect(items[1]).toMatchObject({
      name: 'total',
      inline: 'format',
      source: 'Pay {price, number, ::currency/USD}',
      update: { source: ['Pay ', ['price', 'number', 'currency']] },
    });
    expect(items[2]).toMatchObject({
      name: 'visit',
      inline: 'format',
      rich: true,
    });
  });

  it('canonicalizes exacts, offset, ordinal and fractional counts without treating bindings as branches', async () => {
    write(
      'status.blood',
      `fn show(t: messages.Translator) {
      t.unread(n, other: "{user} has # messages", eq_10: "Ten", user: user.name, one: "# message", eq_0: "None", offset: 1)
      t.rank(gt.ordinal(n), other: "#th", one: "#st", two: "#nd", few: "#rd")
      t.weight(gt.fractional(value), one: "# pound", other: "# pounds")
    }`
    );
    const [unread, rank, weight] = await readBloodMessages();
    expect(unread).toMatchObject({
      name: 'unread',
      inline: 'plural',
      branches: ['offset', 'eq_0', 'eq_10', 'one', 'other'],
      source:
        '{count, plural, offset:1 =0 {None} =10 {Ten} one {# message} other {{user} has # messages}}',
      update: {
        source: [
          [
            'count',
            'plural',
            {
              '=0': 'None',
              '=10': 'Ten',
              one: [0, ' message'],
              other: [['user'], ' has ', 0, ' messages'],
            },
            1,
          ],
        ],
      },
    });
    expect(rank).toMatchObject({
      name: 'rank',
      inline: 'ordinal',
      branches: ['one', 'two', 'few', 'other'],
      source:
        '{count, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}',
    });
    expect(weight).toMatchObject({
      name: 'weight',
      inline: 'plural',
      fractional: true,
      branches: ['one', 'other'],
    });
  });

  it('orders signed exacts numerically and preserves the original Blood field names', async () => {
    write(
      'deltas.blood',
      `let t = messages.bind(locale)
      t.delta(n, eq_1: "Up", eq_neg_1: "Down", other: "#", eq_neg_10: "Low", eq_0: "Same")
      t.delta(n, eq_0: "Same", other: "#", eq_neg_10: "Low", eq_neg_1: "Down", eq_1: "Up")
      t.position(gt.ordinal(n), eq_neg_1: "Unknown", other: "#th")
      t.mass(gt.fractional(n), eq_neg_1: "Missing", other: "{count, number} kg")
    `
    );
    const items = await readBloodMessages();
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({
      branches: ['eq_neg_10', 'eq_neg_1', 'eq_0', 'eq_1', 'other'],
      source:
        '{count, plural, =-10 {Low} =-1 {Down} =0 {Same} =1 {Up} other {#}}',
      update: {
        source: [
          [
            'count',
            'plural',
            {
              '=-10': 'Low',
              '=-1': 'Down',
              '=0': 'Same',
              '=1': 'Up',
              other: [0],
            },
          ],
        ],
      },
    });
    expect(items[1]?.source).toBe(
      '{count, selectordinal, =-1 {Unknown} other {#th}}'
    );
    expect(items[2]?.source).toBe(
      '{count, plural, =-1 {Missing} other {{count, number} kg}}'
    );
    expect((await inline()).errors).toEqual([]);
  });

  it('permits other date, time and ordinal bindings inside fractional plural branches', async () => {
    write(
      'weight.blood',
      `let t = messages.bind(locale)
      t.result(gt.fractional(weight), other: "# kg at {when, date}, {when, time}, {rank, selectordinal, one {#st} other {#th}}", when: timestamp, rank: index)
    `
    );
    expect((await inline()).errors).toEqual([]);
  });

  it('deduplicates methods across files while preserving every source occurrence for GT', async () => {
    write(
      'a.blood',
      `let t = messages.bind(locale)
      t.hello("Hi {first} {last}", first: a, last: b)
      t.likes(n, one: "# like", other: "# likes")`
    );
    write(
      'b.blood',
      `fn draw(tr: messages.Translator) {
      tr.hello("Hi {first} {last}", last: y, first: x)
      tr.likes(count, other: "# likes", one: "# like")
    }`
    );
    const items = await readBloodMessages();
    expect(items.map((item) => item.name)).toEqual(['hello', 'likes']);
    for (const item of items)
      expect(item.update.metadata.filePaths).toEqual(['a.blood', 'b.blood']);
    const merged = await inline();
    expect(merged.errors).toEqual([]);
    expect(merged.updates).toHaveLength(2);
    expect(Object.keys(merged.updates[0]!.metadata.sourceCode!)).toEqual([
      'a.blood',
      'b.blood',
    ]);
    expect((await inline(true)).updates).toHaveLength(4);
  });

  it.each([
    ['messages.bind().text("Save")', 'messages.bind needs one locale'],
    [
      't.terms_links("Read <guide>this</guide>")',
      'Missing Blood message argument "guide"',
    ],
    [
      't.terms_links("Read <guide>this</guide>", help: .Help)',
      'Unused Blood message argument "help"',
    ],
    ['t.terms_links("Plain")', 'needs a rich text tag'],
    ['t.gt_inline_0("Save")', 'reserved by gt-blood'],
    ['t.unread(n, one: "# message")', '"other" branch'],
    ['t.unread(n, onne: "one", other: "many")', 'Unknown plural branch'],
    ['t.unread(n, eq_01: "one", other: "many")', 'Invalid exact'],
    ['t.unread(n, eq_neg_0: "zero", other: "many")', 'Invalid exact'],
    ['t.unread(n, eq_neg_01: "one", other: "many")', 'Invalid exact'],
    [
      't.unread(n, eq_neg_9007199254740992: "big", other: "many")',
      'Invalid exact',
    ],
    ['t.unread(n, eq_neg_: "missing", other: "many")', 'Invalid exact'],
    [
      't.x(gt.fractional(n), other: "{count, date}")',
      'fractional Blood count cannot be used for date',
    ],
    [
      't.x(gt.fractional(n), other: "<b>{count, time}</b>")',
      'fractional Blood count cannot be used for time',
    ],
    [
      't.x(gt.fractional(n), other: "{count, selectordinal, one {#st} other {#th}}")',
      'fractional Blood count cannot be used for selectordinal',
    ],
    [
      't.x(gt.ordinal(gt.fractional(n)), other: "#th")',
      'fractional Blood count cannot be used for selectordinal',
    ],
    [
      't.x(gt.fractional(gt.ordinal(n)), other: "#th")',
      'fractional Blood count cannot be used for selectordinal',
    ],
    ['t.unread(n, eq_: "one", other: "many")', 'Invalid exact'],
    [
      't.unread(n, other: "many", other: "more")',
      'Duplicate Blood message argument',
    ],
    ['t.unread(n, offset: x, other: "#")', 'offset must'],
    ['t.unread(n, other: x)', 'literal ICU'],
    ['t.unread(n, other: "{name}")', 'Missing Blood message argument'],
    ['t.unread(n, count: 2, other: "#")', 'already supplies'],
    ['t.unread(gt.ordinal(), other: "#")', 'needs one count'],
    ['t.unread(gt.fractional(n,m), other: "#")', 'needs one count'],
    ['t.greeting("Hello {name}")', 'Missing Blood message argument'],
    ['t.greeting("Hello", name: n)', 'Unused Blood message argument'],
    [
      't.greeting("Hello {name}", name: n, name: other)',
      'Duplicate Blood message argument',
    ],
    ['t.greeting("Hello {name}", name: )', 'Missing value'],
    ['t.greeting("Hello {name}", name)', 'Expected a named'],
    ['t.greeting(dynamic, name: n)', 'literal ICU'],
    ['t.fn("Hello")', 'Blood identifier'],
    ['t.greeting("{let}", let: n)', 'Blood identifier'],
    ['t.select(match role { .Admin => dynamic })', 'dynamic expression'],
    ['t.label("Open") t.label("Close")', 'Duplicate Blood message field'],
    [
      't.x(n, other: "#") t.x(gt.fractional(n), other: "#")',
      'Duplicate Blood message field',
    ],
    [
      '@derive(gt.Messages) struct M { title: str = "Save" } t.title("Save")',
      'Duplicate Blood message field',
    ],
  ])('rejects invalid translator calls in %s', async (body, reason) => {
    write('bad.blood', `let t = messages.bind(locale)\n${body}`);
    await expect(readBloodMessages()).rejects.toThrow(reason);
  });
});

describe('Native Blood string tags', () => {
  it('links the product of finite choices and keeps runtime values opaque', async () => {
    write(
      'main.blood',
      't"${t.derive(match role { .Member => "Join", .Admin => "Manage" })} ${t.derive(if shared { "shared" } else { "private" })} project $title"'
    );
    const messages = await readBloodMessages();
    expect(messages.map((m) => m.source)).toEqual([
      'Join shared project {v0}',
      'Join private project {v0}',
      'Manage shared project {v0}',
      'Manage private project {v0}',
    ]);
    const id = hashMessageVariants(
      messages.map((m) => m.update.metadata.hash!)
    );
    expect(messages.every((m) => m.update.metadata.staticId === id)).toBe(true);
    expect(messages[3]?.tag?.key).toEqual([
      '',
      'd',
      'Manage',
      ' ',
      'd',
      'private',
      ' project ',
      'v',
      '',
    ]);
    const { updates, errors } = await inline();
    expect(errors).toEqual([]);
    expect(updates).toHaveLength(4);
    expect(updates[0]?.source).toEqual(['Join shared project ', ['v0']]);
  });

  it.each([
    ['t"${t.derive(input)}"', /dynamic/],
    ['t"${gt.derive(if x { "A" } else { "B" })}"', /t\.derive/],
    ['let choice = t.Plural { n, other: "# items" }', /directly/],
    ['let value = t.currency(total, "GBP")', /directly/],
    ['t"${t.num(price, style)}"', /literal/],
    ['t"${t.unit(price, "something")}"', /unit/],
    ['t"${t.date(ms, "clock")}"', /date/],
    ['t"${t.PluralParts { n, other: t.part"${t.derive(input)}" }}"', /dynamic/],
  ] as const)(
    'rejects unextractable calls before upload: %s',
    async (code, match) => {
      write('main.blood', code);
      const { updates, errors } = await inline();
      expect(updates).toEqual([]);
      expect(errors.join(' ')).toMatch(match);
      await expect(readBloodMessages()).rejects.toThrow(match);
    }
  );
});
