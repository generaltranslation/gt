import { describe, expect, it } from 'vitest';
import { findBloodMessages } from '../findBloodMessages.js';

describe('Blood branch diagnostics', () => {
  it.each([
    ['onee: "One"', 5, /onee.*"one"/],
    ['eq_01: "One"', 5, /eq_01.*eq_1/],
    ['eq_0: "Again"', 5, /Duplicate.*eq_0/],
    ['one:', 5, /Missing.*one/],
    ['one: dynamic', 10, /one.*literal string.*t\.part"# items for \$name"/],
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
        '    other: t.part"# from $who"',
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
      '  other: t.part"Rank ${t.Ordinal { n: rank, one: "#st" }}"',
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
      '})} # items" }}"',
    ].join('\n');
    expect(() => findBloodMessages('menu.blood', source)).toThrow(
      /menu\.blood \(3:12\).*dynamic.*literal/
    );
  });

  it('explains how to fix a misplaced part', () => {
    expect(() =>
      findBloodMessages('app.blood', 'let label = t.part"Hi"')
    ).toThrow(
      /app\.blood \(1:13\).*t\.part.*branch.*t\.Plural.*complete message/
    );
  });
});
