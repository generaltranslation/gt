import { describe, expect, it } from 'vitest';
import { findBloodMessages } from '../findBloodMessages.js';

describe('Blood choice calls', () => {
  it.each([
    ['plural', 'plural', 'i64'],
    ['ordinal', 'selectordinal', 'i64'],
    ['fractional', 'plural', 'f64'],
  ])('extracts a whole t.%s call as one message', (helper, kind, count) => {
    const call = [
      't.' + helper + '(quantity(a, b),',
      '  one: "One file",',
      '  other: t.part"${t.COUNT} files for $who",',
      ')',
    ].join('\n');
    const source = 'fn view() { v.label(' + call + ') }';
    const sites = findBloodMessages('view.blood', source);
    expect(sites).toHaveLength(1);
    const site = sites[0]!;
    expect(source.slice(site.start, site.end)).toBe(call);
    expect(site.metadata).toEqual({});
    expect(site.variants).toMatchObject([
      {
        source: '{v0, ' + kind + ', one {One file} other {# files for {v1}}}',
        tag: { slots: [count, 'str'] },
      },
    ]);
  });

  it('groups derived branches inside a call without extracting its helpers again', () => {
    const sites = findBloodMessages(
      'view.blood',
      't.plural(n, other: t.part"${t.derive(if done { "Done" } else { "Open" })} ${t.COUNT}")'
    );
    expect(sites).toHaveLength(1);
    expect(sites[0]!.variants.map(({ source }) => source)).toEqual([
      '{v0, plural, other {Done #}}',
      '{v0, plural, other {Open #}}',
    ]);
  });

  it('reports a nested standalone call at the inner choice', () => {
    const source = 't"Files: ${t.plural(n, other: "many")}"';
    expect(() => findBloodMessages('view.blood', source)).toThrow(
      /view\.blood \(1:12\).*t\.plural.*t\.Plural/
    );
  });

  it.each([
    [
      't"Report ${"prefix ${t.plural(n, other: "files")}"}"',
      /t\.plural.*complete message/,
    ],
    ['t"Report ${label("prefix ${t.COUNT}")}"', /t\.COUNT.*t\.part/],
  ])('checks ordinary interpolations inside %s', (source, error) => {
    expect(() => findBloodMessages('view.blood', source)).toThrow(error);
  });

  it('checks a nested translated string in its own scope', () => {
    const sites = findBloodMessages(
      'view.blood',
      't"Report ${label(t"Rank ${t.Ordinal { n, other: t.part"${t.COUNT}th" }}")}"'
    );
    expect(sites.map((s) => s.variants[0]?.source)).toEqual([
      'Report {v0}',
      'Rank {v0, selectordinal, other {#th}}',
    ]);
  });

  it('keeps calls and COUNT local to the right scope', () => {
    const source = `
      test "ignored" { t.plural(n) t.COUNT }
      fn other(t: Table) { t.plural(n) t.COUNT }
      fn view() {
        item.t.plural(n)
        item.t.COUNT
        for t in widgets { t.ordinal(n) t.COUNT }
        widgets.map { t => t.fractional(n) }
        if ready { let t = t.plural(n, other: "First"); t.COUNT }
        if done { let t: str = t.ordinal(rank, other: "Second"); t.plural(n) }
        t.fractional(weight, other: "Third")
      }
    `;
    expect(
      findBloodMessages('view.blood', source).map((s) => s.variants[0]?.source)
    ).toEqual([
      '{v0, plural, other {First}}',
      '{v0, selectordinal, other {Second}}',
      '{v0, plural, other {Third}}',
    ]);
  });

  it.each([
    'let n = t.COUNT',
    'let t = t.COUNT',
    'draw(t.COUNT)',
    '"${t.COUNT}"',
  ])('rejects an unbound count in %s', (source) => {
    const parse = () => findBloodMessages('view.blood', source);
    expect(parse).toThrow(
      'view.blood (1:' + (source.indexOf('t.COUNT') + 1) + ')'
    );
    expect(parse).toThrow(/t\.COUNT.*branch.*t\.part/);
  });
});

describe('Blood branch diagnostics', () => {
  it.each([
    ['onee: "One"', 5, /onee.*"one"/],
    ['eq_01: "One"', 5, /eq_01.*eq_1/],
    ['eq_0: "Again"', 5, /Duplicate.*eq_0/],
    ['one:', 5, /Missing.*one/],
    [
      'one: dynamic',
      10,
      /one.*literal string.*t\.part"\$\{t\.COUNT\} items for \$name"/,
    ],
    ['one: "$who"', 10, /one.*Prefix.*t\.part/],
    ['one: t.part "One"', 10, /one.*no space/],
    ['one: ""', 10, /one.*empty.*t\.part""/],
    ['one: t.part"${t.num(price, style)}"', 32, /t\.num.*literal/],
  ] as const)(
    'points to the invalid field or value in %s',
    (field, column, reason) => {
      const source = [
        'fn view() {',
        '  t"Status ${t.Plural {',
        '    n, eq_0: "None",',
        '    ' + field + ',',
        '    other: t.part"${t.COUNT} from $who"',
        '  }}"',
        '}',
      ].join('\r\n');
      const parse = () => findBloodMessages('view.blood', source);
      expect(parse).toThrow(`view.blood (4:${column})`);
      expect(parse).toThrow(reason);
    }
  );

  it('points to the nested choice that needs a fallback', () => {
    const source = [
      't"${t.Plural {',
      '  n, one: "Winner",',
      '  other: t.part"Rank ${t.Ordinal { n: rank, one: "first" }}"',
      '}}"',
    ].join('\n');
    expect(() => findBloodMessages('scores.blood', source)).toThrow(
      /scores\.blood \(3:24\).*t\.Ordinal.*other/
    );
  });

  it('points to a dynamic expression inside a derived branch', () => {
    const source = [
      't"${t.Plural { n, other: t.part"${t.derive(match mode {',
      '  .New => "Start"',
      '  .Edit => action',
      '})} ${t.COUNT} items" }}"',
    ].join('\n');
    expect(() => findBloodMessages('menu.blood', source)).toThrow(
      /menu\.blood \(3:12\).*dynamic.*literal/
    );
  });

  it('explains how to fix a misplaced part', () => {
    expect(() =>
      findBloodMessages('app.blood', 'let label = t.part"Hi"')
    ).toThrow(
      /app\.blood \(1:13\).*t\.part.*branch.*t\.plural.*complete message/
    );
  });
});

describe('Blood message visibility', () => {
  it.each(['priv ', 'pub ', ''])(
    'extracts fields in a %sstruct',
    (visibility) => {
      const source = [
        `@derive(gt.Messages) ${visibility}struct Labels {`,
        '  title: str = "Save"',
        '  priv cancel: str = "Cancel"',
        '  pub back: str = "Back",',
        '  @gt.Messages(context: "Action")',
        '  priv submit: str = "Continue"',
        '}',
      ].join('\n');
      expect(findBloodMessages('form.blood', source)).toMatchObject([
        { name: 'title', variants: [{ source: 'Save' }] },
        { name: 'cancel', variants: [{ source: 'Cancel' }] },
        { name: 'back', variants: [{ source: 'Back' }] },
        {
          name: 'submit',
          variants: [{ source: 'Continue' }],
          metadata: { context: 'Action' },
        },
      ]);
    }
  );
});

describe('Blood literal inputs', () => {
  it.each([
    ['context: value()', 'value', /context.*literal.*Toolbar/],
    ['context: "Hello $name"', '"Hello', /context.*literal/],
    ['context: "Prefix" + name', '"Prefix"', /context.*literal/],
    ['context: ""', '""', /context.*nonempty/],
    ['id: code', 'code', /id.*literal.*toolbar/],
    ['id: b"bytes"', 'b"', /id.*literal/],
    ['max_chars: cap', 'cap', /positive integer literal/],
    ['max_chars: 90 + cap', '90', /positive integer literal/],
    ['requires_review: approved', 'approved', /boolean literal/],
  ])(
    'reports the exact metadata expression in %s',
    (option, position, pattern) => {
      const line = '   @gt.Messages(' + option + ')';
      const source = [
        '@derive(gt.Messages) struct Screen {',
        line,
        '   title: str = "Title"',
        '}',
      ].join('\n');
      const parse = () => findBloodMessages('form.blood', source);
      expect(parse).toThrow(
        'form.blood (2:' + (line.indexOf(position) + 1) + ')'
      );
      expect(parse).toThrow(pattern);
    }
  );

  it.each(['label', 'make()', '"$name"', '"Hi" + name', 'b"bytes"'])(
    'rejects a computed template %s at its value',
    (value) => {
      const source =
        '@derive(gt.Messages) struct Labels {\n  title: str = ' + value + '\n}';
      expect(() => findBloodMessages('form.blood', source)).toThrow(
        /form\.blood \(2:16\).*literal default.*ICU/
      );
    }
  );

  it.each([
    ['(t.plural)(n, other: input)', /t\.plural directly/],
    ['t.ordinal<str>(n, other: input)', /t\.ordinal directly/],
    ['let alias = t.fractional', /t\.fractional directly/],
    ['let alias = t.currency', /directly inside/],
    [
      't"${t.Plura { n, other: "plain" }}"',
      /Unsupported choice record.*t.Plural/,
    ],
    [
      't"Pay ${t.Format_currency { value: cost, style: code }}"',
      /manually constructed.*t\.currency/,
    ],
    [
      'let value = t.Derived { value: input }',
      /manually constructed.*t\.derive/,
    ],
    [
      't"${t.derive(if t.plural(n, other: input) == "A" { "A" } else { "B" })}"',
      /t\.plural.*complete message/,
    ],
    ['t"${t.derive(match t.COUNT { _ => "A" })}"', /t\.COUNT.*t\.part/],
    ['t"${t.unit(length, unit)}"', /literal unit.*kilometer/],
    ['t"${t.currency(price, code)}"', /literal ISO currency.*gt\.currency/],
    ['t"${t.date(now, style)}"', /literal style.*omit/],
    ['t"${t.time(now, "short".trim())}"', /literal style.*omit/],
    ['t"${t.num(n, "integer" + suffix)}"', /literal style.*omit/],
  ])('rejects indirect or dynamic inputs in %s', (source, pattern) => {
    expect(() => findBloodMessages('form.blood', source)).toThrow(pattern);
  });

  it('preserves dynamic holes, escaped dollars and raw literal strings', () => {
    const sites = findBloodMessages(
      'form.blood',
      [
        't.plural(n, one: r#"$name"#, other: t.part"$$ $br $r $b")',
        't"${t.derive(if ok { "Hi" } else { "Goodbye" })} ${user.name}"',
      ].join('\n')
    );
    expect(sites.flatMap((s) => s.variants.map((v) => v.source))).toEqual([
      '{v0, plural, one {$name} other {$ {v1} {v2} {v3}}}',
      'Hi {v0}',
      'Goodbye {v0}',
    ]);
  });
});
