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
  it('reads tags and declared rich fields, ignoring comments, tests and unrelated literals', async () => {
    write(
      'main.blood',
      String.raw`namespace demo
// t"example"
const EXAMPLE: str = r#"t"example""#
test "in the source" { t"ignored" }
fn draw() {
    v.button("save", t"Save", .Save)
    let msg = t"Save"
    let cost = t"$$price is \"high\""
}
@derive(gt.Messages) struct Copy {
    guide: str = "Click <link>here</link>."
    raw: str = r#"This is "$literal""#
}`
    );
    for (const file of [
      'gt_generated.blood',
      'main_tests.blood',
      'main_spec.blood',
      'std/strings.blood',
      'tests/ignored.blood',
    ])
      write(file, 't"ignored"');
    const messages = await readBloodMessages();
    expect(
      messages.map(({ source, line, rich }) => [source, line, rich])
    ).toEqual([
      ['Save', 6, false],
      ['Save', 7, false],
      ['$price is "high"', 8, false],
      ['Click <link>here</link>.', 11, true],
      ['This is "$literal"', 12, false],
    ]);
    expect(messages[3]?.update.source).toEqual([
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
      String.raw`t"\u{1F604} \x41"
@derive(gt.Messages) struct Lines {
  body: str = """
    First
    Second
    """
}`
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
        '/// t"example only"',
        '@derive(gt.Messages) struct Lines {',
        '  body: str = """',
        '  Cost: $$total\\n  Paid',
        '  ',
        '  More: https://example.com',
        '  """',
        '}',
        't"Use \\\\n to insert a newline."',
        't"$$${t.derive(if paid { "10" } else { "20" })}"',
      ].join('\r\n')
    );
    expect((await readBloodMessages()).map((m) => m.source)).toEqual([
      'Cost: $total\n  Paid\n\nMore: https://example.com',
      'Use \\n to insert a newline.',
      '$10',
      '$20',
    ]);
  });

  it('supports nested literal conditions within a derived match arm', async () => {
    write(
      'nested.blood',
      [
        't"${t.derive(match mode {',
        '  .New => if empty { "Start" } else { "Continue" }',
        '  .Edit => if user { "Edit name" } else { "Edit title" }',
        '  _ => "Exit"',
        '})}"',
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

  it('expands and links finite t.derive variants, including combinations and match arms', async () => {
    write(
      'demo.blood',
      [
        't"Please ${t.derive(if old { "archive" } else { "delete" })} ${t.derive(match what { .File => "file", _ => "folder" })}."',
        't"${t.derive(if a { "Yes" } else if b { "No" } else { "Maybe" })}"',
        't"${t.derive(match which {',
        '    .A => "Home"',
        '    .B => { "End" }',
        '})}"',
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
      write(file, 'namespace app\nt"Save"\n\nt"${t.derive(\n  "Save"\n)}"');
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
        { target: 't"Save"' },
        { target: 't"${t.derive(\n  "Save"\n)}"' },
      ],
    });
  });

  it('skips only the root workspace manifest, not modules with the same name', async () => {
    write('workspace.blood', 't"Not source"');
    write('views/workspace.blood', 't"Title"');
    expect(
      (await readBloodMessages(['**/workspace.blood'])).map((m) => m.source)
    ).toEqual(['Title']);
  });

  it('excludes unloaded files, directories and Blood globs from generation and upload', async () => {
    write(
      'package.blood',
      `Package {
      src: "src"
      unloaded: ["src/discarded.blood", "./src/archive/", "src/wip*.blood",
        "src/**/draft.blood", "src/[old].blood"]
    }`
    );
    for (const name of [
      'discarded',
      'archive/old',
      'wip/sub/page',
      'draft',
      'nested/draft',
      '[old]',
    ]) {
      write('src/' + name + '.blood', 't"Discarded"');
    }
    write('src/archive_new.blood', 't"Keep"');
    write('src/o.blood', 't"Other"');
    const files = ['src/archive_new.blood', 'src/o.blood'];
    expect(
      (await readBloodMessages(['src/**/*.blood'])).map((m) => m.file)
    ).toEqual(files);
    const result = await inline();
    expect(result.errors).toEqual([]);
    expect(result.updates.flatMap((u) => u.metadata.filePaths)).toEqual(files);
  });

  it('resolves workspace-prefixed unloaded paths and keeps explicit package-relative paths', async () => {
    const dir = path.basename(root);
    write(
      'package.blood',
      `Package { unloaded: ["${dir}/old.blood", "./${dir}/local.blood"] }`
    );
    write('old.blood', 't"Discarded"');
    write(dir + '/local.blood', 't"Discarded"');
    write('local.blood', 't"Current"');
    expect((await readBloodMessages()).map((m) => m.source)).toEqual([
      'Current',
    ]);
  });

  it.each(['apps/client', 'apps/*', '**'])(
    'uses the workspace root for member %s',
    async (member) => {
      write('workspace.blood', `Workspace { members: ["${member}"] }`);
      write(
        'apps/client/package.blood',
        'Package { unloaded: ["./apps/client/draft.blood", "apps/client/wip/"] }'
      );
      write('apps/client/workspace.blood', 'namespace client\nt"Title"');
      write('apps/client/draft.blood', 't"Draft"');
      write('apps/client/wip/work.blood', 't"WIP"');
      vi.mocked(process.cwd).mockReturnValue(path.join(root, 'apps/client'));
      expect(
        (await readBloodMessages(['**/*.blood'])).map((m) => m.source)
      ).toEqual(['Title']);
      const result = await inline();
      expect(result.updates.map((u) => u.metadata.filePaths)).toEqual([
        ['workspace.blood'],
      ]);
    }
  );

  it('preserves a workspace root directory name in unloaded paths', async () => {
    const dir = path.basename(root);
    write('workspace.blood', 'Workspace { members: ["."] }');
    write('package.blood', `Package { unloaded: ["${dir}/draft.blood"] }`);
    write('draft.blood', 't"Live"');
    write(dir + '/draft.blood', 't"Excluded"');
    expect((await readBloodMessages()).map((m) => m.source)).toEqual(['Live']);
    expect((await inline()).updates.map((u) => u.metadata.filePaths)).toEqual([
      ['draft.blood'],
    ]);
  });

  it('keeps a nonmember package relative to its own root', async () => {
    write('workspace.blood', 'Workspace { members: ["apps/*"] }');
    write(
      'apps/other/client/package.blood',
      'Package { unloaded: ["./draft.blood"] }'
    );
    write('apps/other/client/draft.blood', 't"Draft"');
    write('apps/other/client/main.blood', 't"Main"');
    vi.mocked(process.cwd).mockReturnValue(
      path.join(root, 'apps/other/client')
    );
    expect((await readBloodMessages()).map((m) => m.source)).toEqual(['Main']);
  });

  it('rejects an unreadable unloaded list instead of uploading excluded text', async () => {
    write('package.blood', 'Package { unloaded: [dynamic] }');
    write('main.blood', 't"Private"');
    await expect(readBloodMessages()).rejects.toThrow(
      /unloaded in package.blood/
    );
    expect(await inline()).toMatchObject({
      updates: [],
      errors: [expect.stringContaining('unloaded in package.blood')],
    });
  });

  it('preserves source locations and merges duplicate paths for upload', async () => {
    write('a.blood', 'fn draw() { t"Save" }');
    write('nested/b.blood', 'fn draw() { t"Save" }');
    expect(
      (await readBloodMessages(['nested/**/*.blood'])).map((m) => m.file)
    ).toEqual(['nested/b.blood']);
    const result = await inline();
    expect(result.errors).toEqual([]);
    expect(result.updates).toHaveLength(1);
    expect(result.updates[0]?.metadata).toMatchObject({
      filePaths: ['a.blood', 'nested/b.blood'],
      sourceCode: {
        'a.blood': [{ target: 'fn draw() { t"Save" }' }],
        'nested/b.blood': [{ target: 'fn draw() { t"Save" }' }],
      },
    });
    expect((await inline(true)).updates).toHaveLength(2);
  });

  it.each(['a', 'z'])(
    'retains unambiguous upload metadata when shared labels sort at %s',
    async (name) => {
      write('m.blood', 't"Save" t"Delete"');
      write(
        name + '.blood',
        '@derive(gt.Messages) struct Copy { @gt.Messages(id: "toolbar.save") save: str = "Save" } t"${t.derive(if flag { "Delete" } else { "Archive" })}"'
      );
      const { files } = await collectFiles(
        {} as TranslateFlags,
        {
          defaultLocale: 'en',
          locales: ['es'],
          publish: false,
          files: {
            placeholderPaths: { gt: '[locale].json' },
            gtJson: { parsingFlags: GT_PARSING_FLAGS_DEFAULT },
          },
        } as Settings,
        Libraries.GT_BLOOD
      );
      const key = (source: string) =>
        hashSource({ dataFormat: 'MESSAGE_TREE', source });
      const staticId = hashMessageVariants([key('Delete'), key('Archive')]);
      expect(files[0]?.formatMetadata).toMatchObject({
        [key('Save')]: { id: 'toolbar.save' },
        [key('Delete')]: { staticId },
        [key('Archive')]: { staticId },
      });
    }
  );

  it('collects message trees and field metadata for the GTJSON upload', async () => {
    write(
      'labels.blood',
      '@derive(gt.Messages) struct Copy { @gt.Messages(id: "hello", requires_review: true) greeting: str = "Hi {name}" }'
    );
    write('dictionary.json', '{"extra":"Only in JS"}');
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
    ['t"Hi \\$name"', 'Write $$'],
    ['t"\\u{d800}"', 'Invalid escape'],
    ['t"\\x80"', 'Invalid escape'],
    ['t"""inline"""', 'start with a newline'],
    ['t"${t.derive(if flag { "ok" })}"', 'dynamic expression'],
    [
      't"${t.derive(match flag { true => "text".trim(), _ => "fallback" })}"',
      'dynamic expression',
    ],
    ['t"${t.derive(match flag { => "text" })}"', 'dynamic expression'],
    ['t"unclosed', 'Unclosed Blood string'],
    ['t"${t.derive(if b { "yes" } else { unknown })}"', 'dynamic expression'],
    [
      't"${t.derive(match b { .Yes => variable, _ => "no" })}"',
      'dynamic expression',
    ],
    ['t"${t.derive(if b { "Hi $name" } else { "Hi" })}"', 'dynamic expression'],
    [
      't"${t.derive(if b { "Hi ${user.name}" } else { "Hi" })}"',
      'dynamic expression',
    ],
    ['t.caption"Save"', 'Use t"…"'],
    [
      '@derive(gt.Messages) struct M { value: str = "<b>Open" }',
      'Invalid ICU string in Blood message. Details:',
    ],
    [
      '@derive(gt.Messages) struct M { value: str = lookup() }',
      'literal default',
    ],
    [
      '@derive(gt.Messages) struct M { @gt.Messages(max_chars: 0) label: str = "Save" }',
      'positive integer',
    ],
    ['v.label(t"oops"', 'Missing )'],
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

  it.each(['a', 'b'])(
    'reserves rich tag bindings before upload when the rich field is in %s.blood',
    async (file) => {
      write(
        file + '.blood',
        '@derive(gt.Messages) struct A { help: str = "<guide>Read</guide>" }'
      );
      write(
        (file === 'a' ? 'b' : 'a') + '.blood',
        '@derive(gt.Messages) struct B { help_links: str = "Links" }'
      );
      const conflict =
        /b\.blood \(1:\d+\).*help_links.*tag bindings.*a\.blood:1/;
      await expect(readBloodMessages()).rejects.toThrow(conflict);
      expect((await inline()).errors).toEqual([
        expect.stringMatching(conflict),
      ]);
    }
  );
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
  expect(result.errors.join('\n')).toMatch(
    /bad\.blood \(2:5\).*::currency\/USD/
  );
  expect(result.errors.join('\n')).toContain('both text and a numeric');
  expect(result.errors.join('\n')).toContain('reserved by gt-blood');
});

describe('Blood tag scope', () => {
  it.each([
    't .plural(n, other: input.clone())',
    'if opt is .Empty { t.plural(n, other: input.clone()) }',
    'if opt is .Table { t: x } { t.plural(n, other: input.clone()) }',
    't // spacing\n .plural(n, other: input.clone())',
    'r#t.plural(n, other: input.clone())',
    't.r#plural(n, other: input.clone())',
    't.plural(n, other: "$b")',
    't.plural(n, other: "$r")',
    'let t = (t.plural(n, other: input.clone())); move t',
    'let t = id(t.plural(n, other: input.clone())); move t',
    'let t = if ready { t.plural(n, other: input.clone()) } else { "Done" }; move t',
    'let t = match mode { .A => t.plural(n, other: input.clone()), .B => "Done" }; move t',
    'match opt { .Table { t: x } => t.plural(n, other: input.clone()), .Other => "" }',
  ])('checks static wording through %s', async (expression) => {
    write('edge.blood', 'fn view() needs { t .Intl } { ' + expression + ' }');
    await expect(readBloodMessages()).rejects.toThrow(
      /literal string.*t\.part/
    );
    expect((await inline()).errors.join('')).toMatch(
      /edge\.blood.*literal string.*t\.part/
    );
  });

  it('keeps the outer namespace during initialization and restores it after local bindings', async () => {
    write(
      'scope.blood',
      `
      fn view() {
        if ready { let t = (t.plural(n, other: "First")); t.plural(n) }
        if ready { let (t, _) = (a, b); t.plural(n) }
        if ready { let .Table(t) = opt else { return }; t.plural(n) }
        if opt is .Table(t) && t.plural(n) == "test" { t.plural(n) }
        if opt is .Table { item: t } { t.plural(n) }
        use_tbl(item, { t: Table => t.plural(n) })
        gt.T(mut table, move text) { mut t, move run => t.num(run.text) }
        match opt { .Table(t) if n > 0 => t.plural(n), .Other => t"Second" }
        t .plural(n, other: "Third")
      }
    `
    );
    expect((await readBloodMessages()).map((m) => m.source)).toEqual([
      '{v0, plural, other {First}}',
      'Second',
      '{v0, plural, other {Third}}',
    ]);
  });

  it('respects closure bindings inside ordinary interpolations', async () => {
    write('local.blood', 't"Results: ${items.map { t => t.num() }.len()}"');
    expect((await readBloodMessages()).map((m) => m.source)).toEqual([
      'Results: {v0}',
    ]);
  });

  it('ignores shadowed tags and restores the namespace outside each binding', async () => {
    write(
      'screen.blood',
      `
      fn other(t: Widget) needs { t.Intl } fails { Error } {
        t"parameter"
        t.caption"parameter tag"
        t.num(x)
      }
      fn screen() {
        if ready { let t = t"Ready"; t"local" }
        if let t = widget() { t"conditional" }
        while let t = widget() { t"loop" }
        for t in widgets { t"iterator" }
        match state {
          .Widget(t) => t"pattern"
          .Screen => t"Screen"
          t => t"binding"
        }
        v.map { t => t"closure" }
        if ready { const t = widget(); t"constant" }
        obj.t"member"
        obj.t.caption"member tag"
        t"Home"
      }
    `
    );
    expect((await readBloodMessages()).map((m) => m.source)).toEqual([
      'Ready',
      'Screen',
      'Home',
    ]);
  });

  it('only extracts string tags and declared fields, never inferred method calls', async () => {
    write(
      'ui.blood',
      `
      @derive(gt.Messages)
      pub struct Screen { title: str = "Title" }
      fn view() {
        panel.text("Caption")
        panel.plural(n, other: "Files")
        t.title()
        t.set_locale("es")
        t"Button"
      }
    `
    );
    expect((await readBloodMessages()).map((m) => m.source)).toEqual([
      'Title',
      'Button',
    ]);
  });

  it('walks tag expressions in function calls, nested strings and match arms', async () => {
    write(
      'ui.blood',
      [
        'fn view() {',
        '  let title = "Status ${t"Ready"}"',
        '  let label = match role { .Admin => t"Manage", _ => t"View" }',
        '  v.label(t"Hello, ${user.name}!")',
        '}',
      ].join('\n')
    );
    const messages = await readBloodMessages();
    expect(messages.map((m) => m.source)).toEqual([
      'Ready',
      'Manage',
      'View',
      'Hello, {v0}!',
    ]);
    expect(messages.every((m) => !m.update.metadata.staticId)).toBe(true);
  });

  it('keeps repeated sites for code generation and deduplicates upload by tree', async () => {
    write(
      'a.blood',
      't"Hi $first $last" t"${t.Plural { n, one: t.part"${t.COUNT} like", other: t.part"${t.COUNT} likes" }}"'
    );
    write(
      'b.blood',
      't"Hi $firstName $lastName" t"${t.Plural { n: likes, other: t.part"${t.COUNT} likes", one: t.part"${t.COUNT} like" }}"'
    );
    const items = await readBloodMessages();
    expect(items).toHaveLength(4);
    const merged = await inline();
    expect(merged.errors).toEqual([]);
    expect(merged.updates).toHaveLength(2);
    for (const item of merged.updates) {
      expect(item.metadata.filePaths).toEqual(['a.blood', 'b.blood']);
      expect(Object.keys(item.metadata.sourceCode!)).toEqual([
        'a.blood',
        'b.blood',
      ]);
    }
    expect((await inline(true)).updates).toHaveLength(4);
  });

  it('keeps ICU offsets, nested rich text and actions on the declaration', async () => {
    write(
      'labels.blood',
      `@derive(gt.Messages)
      struct Labels {
        count: str = "{n, plural, offset:1 =1 {<user>{name}</user>} other {<user>{name}</user> and # guests}}"
        visit: str = "Read <guide><strong>{title}</strong></guide>."
      }
      fn draw() {
        t.count(n: guests, name: name)
        t.visit_links(title: title, guide: .Open, strong: .Style)
      }`
    );
    const messages = await readBloodMessages();
    expect(messages.map((m) => [m.name, m.rich])).toEqual([
      ['count', true],
      ['visit', true],
    ]);
    expect(messages[0]?.update.source).toEqual([
      [
        'n',
        'plural',
        {
          '=1': [['user', 'tag', [['name']]]],
          other: [['user', 'tag', [['name']]], ' and ', 0, ' guests'],
        },
        1,
      ],
    ]);
    expect(messages[1]?.update.source).toEqual([
      'Read ',
      ['guide', 'tag', [['strong', 'tag', [['title']]]]],
      '.',
    ]);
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
    [
      'let choice = t.Plural { n, other: t.part"${t.COUNT} items" }',
      /directly/,
    ],
    ['let value = t.currency(total, "GBP")', /directly/],
    ['t"${t.num(price, style)}"', /literal/],
    ['t"${t.unit(price, "something")}"', /unit/],
    ['t"${t.date(ms, "clock")}"', /date/],
    ['t"${t.Plural { n, other: t.part"${t.derive(input)}" }}"', /dynamic/],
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

describe('Blood messages that share a hash', () => {
  const tag = 'fn draw() { v.button("save", t"Save", .Save) }';
  const optedOut = `@derive(gt.Messages) struct Copy {
  @gt.Messages(requires_review: false)
  save: str = "Save"
}`;

  it.each([
    ['a.blood', 'z.blood'],
    ['z.blood', 'a.blood'],
  ])(
    'inherits the project review policy when the tag is in %s',
    async (tagFile, fieldFile) => {
      write(tagFile, tag);
      write(fieldFile, optedOut);
      const { updates } = await inline();
      expect(updates).toHaveLength(1);
      expect(updates[0]!.metadata).not.toHaveProperty('requiresReview');
    }
  );

  it('keeps an explicit opt-out that every use agrees on', async () => {
    write('a.blood', optedOut);
    expect((await inline()).updates).toMatchObject([
      { metadata: { requiresReview: false } },
    ]);
  });

  it('records source context once when derived combinations repeat', async () => {
    const star = '${t.derive(if ok { "★" } else { "" })}';
    write('main.blood', `fn draw() { t"Rated ${star.repeat(5)}" }`);
    const { updates, errors } = await inline();
    expect(errors).toEqual([]);
    expect(updates).toHaveLength(6);
    for (const { metadata } of updates)
      expect(metadata.sourceCode!['main.blood']).toHaveLength(1);
  });

  it('reports signature errors with a file, line and column', async () => {
    write(
      'main.blood',
      '@derive(gt.Messages) struct Copy {\n  label: str = "{cost, number, currency}"\n}'
    );
    const { errors } = await inline();
    expect(errors).toEqual([
      expect.stringMatching(/^main\.blood \(2:3\): .*ISO currency code/),
    ]);
  });

  it('rejects IDs the native deriver would reject', async () => {
    write(
      'main.blood',
      `@derive(gt.Messages) struct Copy {
  @gt.Messages(id: "other")
  title: str = "Title"
  other: str = "Other"
}`
    );
    await expect(readBloodMessages()).rejects.toThrow(
      /main\.blood \(4:3\).*Duplicate Blood message ID "other"/
    );
  });
});
