import { icuToMessage } from '@generaltranslation/icu/convert';
import { describe, expect, it } from 'vitest';
import { tagged } from '../tagged.js';
import { tokenizeBlood } from '../tokens.js';

function parse(source: string) {
  const tokens = tokenizeBlood('main.blood', source);
  return tagged(tokens.at(-1)!, (message, fix) => {
    throw new Error([message, fix].filter(Boolean).join(' '));
  });
}

describe('Blood tagged strings', () => {
  it('keeps the original plain text key and escapes ICU syntax', () => {
    const text = "Don't replace {v0} or <b>this</b> and ''";
    const tag = parse('t"' + text + '"');
    expect(tag.key).toEqual([text]);
    expect(tag.slots).toEqual([]);
    expect(icuToMessage(tag.source).tree).toEqual(text);
    expect(parse('t""')).toEqual({ key: [''], source: '', slots: [] });
  });

  it('indexes arbitrary expressions by hole order, including empty literal fragments', () => {
    expect(parse('t"😄 $who${format(a, b)}:é"')).toEqual({
      source: '😄 {v0}{v1}:é',
      key: ['😄 ', 'v', '', 'v', ':é'],
      slots: ['str', 'str'],
    });
    expect(parse('t"${first} ${if flag { "a" } else { "b" }}"')).toEqual({
      source: '{v0} {v1}',
      key: ['', 'v', ' ', 'v', ''],
      slots: ['str', 'str'],
    });
  });

  it('only interprets generated placeholders even across apostrophes and braces', () => {
    const start = "'{}''<hello>{name}'";
    const end = "'</hello>}{";
    const tag = parse('t"' + start + '${value}' + end + '"');
    expect(icuToMessage(tag.source).tree).toEqual([start, ['v0'], end]);
  });

  it('orders supplied plural categories and frames every omitted category', () => {
    const tag = parse(
      't"Hi $name! ${t.Plural { other: "# items", n: total(a,b), one: "# item", eq_0: "None", }}"'
    );
    expect(tag).toEqual({
      source: 'Hi {v0}! {v1, plural, =0 {None} one {# item} other {# items}}',
      key: [
        'Hi ',
        'v',
        '! ',
        'p',
        '@',
        'None',
        '',
        '# item',
        '',
        '',
        '',
        '# items',
        '',
      ],
      slots: ['str', 'i64'],
      helpers: ['Plural'],
    });
    expect(icuToMessage(tag.source).tree).toEqual([
      'Hi ',
      ['v0'],
      '! ',
      [
        'v1',
        'plural',
        { '=0': 'None', one: [0, ' item'], other: [0, ' items'] },
      ],
    ]);
  });

  it('supports shorthand n, ordinal counts, empty other, and multiple choices', () => {
    const tag = parse(
      't"${t.Ordinal { n, other: "#th", one: "#st" }}${t.Plural { n: count, other: "" }}"'
    );
    expect(tag).toEqual({
      source:
        '{v0, selectordinal, one {#st} other {#th}}{v1, plural, other {}}',
      key: [
        '',
        'o',
        '@',
        '',
        '',
        '#st',
        '',
        '',
        '',
        '#th',
        '',
        'p',
        '@',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
      ],
      slots: ['i64', 'i64'],
      helpers: ['Ordinal', 'Plural'],
    });
  });

  it('accepts newline-separated fields and Unicode branch text', () => {
    const tag = parse(
      't"${t.Plural { many: "é"\nn\ntwo: "٢"\nzero: "0"\nfew: "💭"\nother: "#" }}"'
    );
    expect(tag.source).toBe(
      '{v0, plural, zero {0} two {٢} few {💭} many {é} other {#}}'
    );
    expect(tag.key).toEqual([
      '',
      'p',
      '@',
      '',
      '0',
      '',
      '٢',
      '💭',
      'é',
      '#',
      '',
    ]);
  });

  it.each([
    ['other: "x"', /"n"/],
    ['n, one: "x"', /"other"/],
    ['n, onee: "x", other: "y"', /Unknown.*onee/],
    ['n, eq_neg_0: "x", other: "y"', /Invalid exact.*eq_neg_0/],
    ['n, eq_01: "x", other: "y"', /Invalid exact.*eq_01/],
    ['n, eq_1_000: "x", other: "y"', /Invalid exact.*eq_1_000/],
    ['n, eq_9007199254740992: "x", other: "y"', /Invalid exact/],
    ['n, eq_neg_9007199254740992: "x", other: "y"', /Invalid exact/],
    ['n, n: 2, other: "x"', /Duplicate.*n/],
    ['n, other: "x", other: "y"', /Duplicate.*other/],
    ['n:, other: "x"', /Missing/],
    ['n, one: "", other: "x"', /empty/],
    ['n, other: variable', /literal/],
    ['n, other: "${dynamic}"', /literal/],
    ['n, other: "{someone}"', /branch/],
    ['n, other: "{v0, number}"', /branch/],
    ['n, other: "x} two {y"', /branch/],
    ['n, other: "<link>go</link>"', /branch/],
    ['n, other: "{bad"', /branch/],
  ] as const)('rejects invalid branch record %s', (body, expected) => {
    expect(() => parse('t"${t.Plural { ' + body + ' }}"')).toThrow(expected);
  });
});

describe('Blood count parts and formatters', () => {
  it('encodes arbitrary signed selectors in stable lexical order', () => {
    const tag = parse(
      't"${t.Fractional { n: weight, eq_neg_4: "low", eq_2: "two", eq_10: "ten", eq_0: "zero", other: "# kg" }}"'
    );
    expect(tag).toEqual({
      source:
        '{v0, plural, =10 {ten} =2 {two} =-4 {low} =0 {zero} other {# kg}}',
      slots: ['f64'],
      exact: ['eq_10', 'eq_2', 'eq_neg_4'],
      helpers: ['Fractional'],
      key: [
        '',
        'f',
        'eq_10',
        'ten',
        'eq_2',
        'two',
        'eq_neg_4',
        'low',
        '@',
        'zero',
        '',
        '',
        '',
        '',
        '',
        '# kg',
        '',
      ],
    });
  });

  it('retains the count slot first and walks branches in key order', () => {
    const tag = parse(
      't"${t.Plural { other: t.part"# messages for $name", n, one: t.part"One from $sender", eq_neg_1: t.part"Unknown $reason" }}!"'
    );
    expect(tag).toEqual({
      source:
        '{v0, plural, =-1 {Unknown {v1}} one {One from {v2}} other {# messages for {v3}}}!',
      helpers: ['Plural'],
      exact: ['eq_neg_1'],
      slots: ['i64', 'str', 'str', 'str'],
      key: [
        '',
        'p',
        'eq_neg_1',
        ['Unknown ', 'v', ''],
        '@',
        '',
        '',
        ['One from ', 'v', ''],
        '',
        '',
        '',
        ['# messages for ', 'v', ''],
        '!',
      ],
    });
  });

  it('handles nested ordinal, fractional and simple plural branches', () => {
    const tag = parse(
      't"Results ${t.Ordinal { n: place, eq_3: t.part"Third", other: t.part"# for ${t.Fractional { n: weight, other: t.part"# kg of ${t.Plural { n, eq_3: "three", other: "# items" }}" }}" }}"'
    );
    expect(tag.slots).toEqual(['i64', 'f64', 'i64']);
    expect(tag.helpers).toEqual(['Fractional', 'Ordinal', 'Plural']);
    expect(tag.exact).toEqual(['eq_3']);
    expect(tag.key).toEqual([
      'Results ',
      'o',
      'eq_3',
      ['Third'],
      '@',
      '',
      '',
      '',
      '',
      '',
      '',
      [
        '# for ',
        'f',
        '@',
        '',
        '',
        '',
        '',
        '',
        '',
        [
          '# kg of ',
          'p',
          'eq_3',
          'three',
          '@',
          '',
          '',
          '',
          '',
          '',
          '',
          '# items',
          '',
        ],
        '',
      ],
      '',
    ]);
    expect(icuToMessage(tag.source).tree).toEqual([
      'Results ',
      [
        'v0',
        'selectordinal',
        {
          '=3': 'Third',
          other: [
            0,
            ' for ',
            [
              'v1',
              'plural',
              {
                other: [
                  0,
                  ' kg of ',
                  ['v2', 'plural', { '=3': 'three', other: [0, ' items'] }],
                ],
              },
            ],
          ],
        },
      ],
    ]);
  });

  it('mixes literals and parts per branch and keeps literal markers distinct', () => {
    const mixed = parse(
      't"${t.Plural { n, eq_0: "+", one: t.part"$name", other: "++" }}"'
    );
    expect(mixed.source).toBe('{v0, plural, =0 {+} one {{v1}} other {++}}');
    expect(mixed.key).toEqual([
      '',
      'p',
      '@',
      '+',
      '',
      ['', 'v', ''],
      '',
      '',
      '',
      '++',
      '',
    ]);
    expect(mixed.slots).toEqual(['i64', 'str']);
    expect(
      parse('t"${t.Plural { n, eq_0: t.part"", other: "many" }}"').key
    ).not.toEqual(parse('t"${t.Plural { n, other: "many" }}"').key);
  });

  it('formats numbers and dates in nested branches with literal settings', () => {
    const tag = parse(
      't"${t.Plural { n, one: t.part"Paid ${t.currency(total(a,b), "USD",)}", other: t.part"${t.num(rate, "percent")} due ${t.date(stamp,"long")} ${t.time(stamp)}" }}"'
    );
    expect(tag.slots).toEqual(['i64', 'f64', 'f64', 'i64', 'i64']);
    expect(tag.source).toBe(
      '{v0, plural, one {Paid {v1, number, ::currency/USD}} other {{v2, number, percent} due {v3, date, long} {v4, time}}}'
    );
    expect(tag.helpers).toEqual(['Plural', 'currency', 'date', 'num', 'time']);
    expect(icuToMessage(tag.source).formats).toEqual({
      v1: { currency: 'USD' },
    });
  });

  it('retains explicit formatter names and styles in the lookup key', () => {
    const tag = parse(
      't"${t.num(cost)}${t.num(count, "integer")}${t.num(x,"decimal")}${t.date(now,)}${t.time(now,"short")}${t.currency(price,"EUR")}"'
    );
    expect(tag).toEqual({
      source:
        '{v0, number}{v1, number, integer}{v2, number}{v3, date}{v4, time, short}{v5, number, ::currency/EUR}',
      slots: ['f64', 'f64', 'f64', 'i64', 'i64', 'f64'],
      helpers: ['currency', 'date', 'num', 'time'],
      key: [
        '',
        'num',
        '',
        '',
        'num',
        'integer',
        '',
        'num',
        'decimal',
        '',
        'date',
        '',
        '',
        'time',
        'short',
        '',
        'currency',
        'EUR',
        '',
      ],
    });
  });

  it('supports compact numbers and validated unit identifiers', () => {
    const tag = parse(
      't"Distance ${t.unit(d, "kilometer")}, speed ${t.unit(kph, "kilometer-per-hour")}, total ${t.num(x, "compact")}"'
    );
    expect(tag).toEqual({
      source:
        'Distance {v0, number, ::unit/kilometer}, speed {v1, number, ::unit/kilometer-per-hour}, total {v2, number, ::compact-short}',
      key: [
        'Distance ',
        'unit',
        'kilometer',
        ', speed ',
        'unit',
        'kilometer-per-hour',
        ', total ',
        'num',
        'compact',
        '',
      ],
      slots: ['f64', 'f64', 'f64'],
      helpers: ['num', 'unit'],
    });
    expect(icuToMessage(tag.source).formats).toEqual({
      v2: { compactDisplay: 'short', notation: 'compact' },
    });
  });

  it.each([
    ['t.PluralParts { n, other: "plain" }', /Use t.Plural instead/],
    ['t.Ordinal { n, other: t.part "gap" }', /needs t.part/],
    ['t.Fractional { n, other: t.part"ok" + suffix }', /needs t.part/],
    [
      't.Plural { n, other: t.part"${t.Ordinal { n, one: "#st" }}" }',
      /needs an "other"/,
    ],
    ['t.Fractional { n, other: t"$x" }', /literal string/],
    ['t.part"invalid"', /inside/],
    ['(t.Plural { n, other: "# items" })', /directly/],
    ['if flag { t.num(price) } else { t.num(total) }', /directly/],
    ['other(t.currency(price, "USD"))', /directly/],
    ['t.num(t.num(price))', /directly/],
    ['t.Ordinal { n: t.date(stamp), other: "rank" }', /directly/],
    ['t.unit(x)', /supported literal unit/],
    ['t.unit(x, "bogus")', /supported literal unit/],
    ['t.unit(x, "meter-per-unknown")', /supported literal unit/],
    ['t.unit(x, "meter compact-short")', /supported literal unit/],
    ['t.unit(x, unit)', /literal/],
    ['(t.unit(x, "meter"))', /directly/],
    ['t.num()', /Expected a value/],
    ['t.num(, "integer")', /Expected a value/],
    ['t.num(cost, style)', /literal/],
    ['t.num(cost, "integer", "percent")', /single literal/],
    ['t.num(cost, "")', /literal/],
    ['t.num(cost, "currency")', /Invalid.*style/],
    ['t.date(stamp, "percent")', /Invalid.*style/],
    ['t.time(stamp, style)', /literal/],
    ['t.time(stamp, "long} {other")', /Invalid.*style/],
    ['t.currency(cost)', /ISO currency/],
    ['t.currency(cost, "EU")', /ISO currency/],
    ['t.currency(cost, code)', /literal/],
    ['t.currency(cost, "${code}")', /literal/],
    ['t.currency(cost, "US0")', /ISO currency/],
  ] as const)('rejects inconsistent interpolation %s', (body, expected) => {
    expect(() => parse('t"${' + body + '}"')).toThrow(expected);
  });
});
