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
    expect(parse('t.text"😄 $who${format(a, b)}:é"')).toEqual({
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
        '',
        '',
        '#st',
        '',
        '',
        '',
        '#th',
        '',
        'p',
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
    });
  });

  it('accepts newline-separated fields and Unicode branch text', () => {
    const tag = parse(
      't"${t.Plural { many: "é"\nn\ntwo: "٢"\nzero: "0"\nfew: "💭"\nother: "#" }}"'
    );
    expect(tag.source).toBe(
      '{v0, plural, zero {0} two {٢} few {💭} many {é} other {#}}'
    );
    expect(tag.key).toEqual(['', 'p', '', '0', '', '٢', '💭', 'é', '#', '']);
  });

  it.each([
    ['other: "x"', /"n"/],
    ['n, one: "x"', /"other"/],
    ['n, onee: "x", other: "y"', /Unknown.*onee/],
    ['n, eq_1: "x", other: "y"', /Unknown.*eq_1/],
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
