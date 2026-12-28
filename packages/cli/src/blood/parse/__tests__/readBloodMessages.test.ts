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
