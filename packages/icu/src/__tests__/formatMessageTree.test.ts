import { runInNewContext } from 'node:vm';
import { IntlMessageFormat } from 'intl-messageformat';
import { describe, expect, it, vi } from 'vitest';
import type { MessageTree } from '../index';
import { icuToMessage } from '../convert';
import { formatIcu, formatMessageTree } from './format';

describe('formatMessageTree', () => {
  it('matches formatIcu for a localized currency', () => {
    expect(
      formatMessageTree(
        icuToMessage('{n, number, currency}').tree,
        'de',
        { n: 1234.5 },
        { formats: { n: { currency: 'EUR' } } }
      )
    ).toEqual(formatIcu('{n, number, ::currency/EUR}', 'de', { n: 1234.5 }));
  });

  it('defaults to the library locale and empty variables', () => {
    expect(formatMessageTree('Hi')).toBe('Hi');
    expect(formatMessageTree('')).toBe('');
  });

  it('returns a message without placeholders as its text, never as ICU', () => {
    expect(formatMessageTree("It's {cool} #", 'en', {})).toBe("It's {cool} #");
  });

  it('formats every node kind', () => {
    const tree: MessageTree = [
      ['n', 'plural', { one: [0, ' item'], other: [0, ' items'] }],
      ', ',
      ['place', 'selectordinal', { one: [0, 'st'], other: [0, 'th'] }],
      ', ',
      ['role', 'select', { admin: 'admins', other: 'everyone' }],
      ', ',
      ['p', 'number', 'percent'],
      ', ',
      ['d', 'date', 'medium'],
      ', ',
      ['b', 'tag', ['bold ', ['name']]],
    ];
    expect(
      formatMessageTree(
        tree,
        'en',
        {
          n: 2,
          place: 1,
          role: 'admin',
          p: 0.5,
          d: Date.UTC(2025, 0, 15),
          name: 'Ada',
          b: (parts: unknown[]) => `<b>${parts.join('')}</b>`,
        },
        { timeZone: 'UTC' }
      )
    ).toBe('2 items, 1st, admins, 50%, Jan 15, 2025, <b>bold Ada</b>');
  });

  it('subtracts a plural offset before choosing a category and printing #', () => {
    const tree: MessageTree = [
      ['n', 'plural', { '=0': 'nobody', one: 'you', other: [0, ' others'] }, 1],
    ];
    expect(formatMessageTree(tree, 'en', { n: 0 })).toBe('nobody');
    expect(formatMessageTree(tree, 'en', { n: 2 })).toBe('you');
    expect(formatMessageTree(tree, 'en', { n: 4 })).toBe('3 others');
  });

  it('asks a locale’s plural rules once for a count that renders again', () => {
    const select = vi.spyOn(Intl.PluralRules.prototype, 'select');
    const files: MessageTree = [
      ['count', 'plural', { one: [0, ' Datei'], other: [0, ' Dateien'] }],
    ];
    const place: MessageTree = [
      ['count', 'selectordinal', { one: [0, 'st'], other: [0, 'th'] }],
    ];
    const render = (tree: MessageTree, locale: string, count: number) =>
      formatMessageTree(tree, locale, { count });

    // Locales and counts no other test here formats, so nothing is kept yet.
    expect([1, 7, 7, 1, 7].map((count) => render(files, 'nb', count))).toEqual([
      '1 Datei',
      '7 Dateien',
      '7 Dateien',
      '1 Datei',
      '7 Dateien',
    ]);
    expect(select).toHaveBeenCalledTimes(2);
    // Other rules have their own answers: another locale, and the ordinals.
    expect(render(files, 'da', 7)).toBe('7 Dateien');
    expect(render(place, 'nb', 7)).toBe('7th');
    expect(render(place, 'nb', 7)).toBe('7th');
    expect(select).toHaveBeenCalledTimes(4);
    select.mockRestore();
  });

  it('keeps the categories of 256 counts for a locale’s rules, then starts again', () => {
    const select = vi.spyOn(Intl.PluralRules.prototype, 'select');
    const files: MessageTree = [
      ['count', 'plural', { one: [0, ' fil'], other: [0, ' filer'] }],
    ];
    // A locale no other test here formats, and 256 counts from 1000 up.
    const render = (count: number) =>
      formatMessageTree(files, 'sv', { count: 1000 + count });
    for (let count = 0; count < 256; count++) render(count);
    select.mockClear();

    render(0);
    expect(select).not.toHaveBeenCalled();
    // One more count than it keeps.
    render(256);
    render(0);
    expect(select).toHaveBeenCalledTimes(2);
    select.mockRestore();
  });

  it('reports a value no branch matches', () => {
    expect(() =>
      formatMessageTree([['s', 'select', { a: 'A' }]], 'en', { s: 'b' })
    ).toThrow('did not match any of: a');
  });

  it.each([
    ['an empty array', []],
    ['text alone in an array', ['Save']],
    ['an empty array as a selected branch', [['x', 'plural', { other: [] }]]],
    ["an empty array as a tag's children", [['b', 'tag', []]]],
  ])('reports %s, in a tree that was not validated', (_, tree) => {
    expect(() =>
      formatMessageTree(tree as unknown as MessageTree, 'en', {
        x: 1,
        b: () => 'bold',
      })
    ).toThrow('An array without a placeholder is not a message tree');
    // Only a branch that is selected is read.
    expect(
      formatMessageTree(
        [['x', 'plural', { one: [] as unknown as string, other: '' }]],
        'en',
        { x: 2 }
      )
    ).toBe('');
  });

  it.each([
    [
      'a node of a kind it does not know',
      [['x', 'later-kind', {}]],
      'has the kind "later-kind", which is not a kind of message tree node',
    ],
    [
      'a plural count outside a plural',
      [0, ' items'],
      'The plural count is outside a plural or selectordinal branch',
    ],
    [
      'a plural count in a select inside a plural',
      [['x', 'plural', { other: [['s', 'select', { other: [0] }]] }]],
      'The plural count is outside a plural or selectordinal branch',
    ],
  ])('reports %s, in a tree that was not validated', (_, tree, message) => {
    expect(() =>
      formatMessageTree(tree as unknown as MessageTree, 'en', { x: 1, s: 'a' })
    ).toThrow(message);
  });

  it('gives its locales to Intl, which checks them when it formats', () => {
    // Text alone reaches no formatter, so it formats with any locales.
    for (const locales of [[], 'not a locale!', ['en', 'x!']]) {
      expect(formatMessageTree('Hi', locales)).toBe('Hi');
      expect(formatIcu('Hi', locales)).toBe('Hi');
    }
    for (const locales of ['not a locale!', ['en', 'x!']]) {
      expect(() =>
        formatMessageTree([['n', 'number']], locales, { n: 1 })
      ).toThrow(RangeError);
      expect(() => formatIcu('{n, number}', locales, { n: 1 })).toThrow(
        RangeError
      );
    }
    // A skeleton asks for a locale's hour, which changes none of this.
    expect(formatIcu('{n, number, ::.00}', [], { n: 1.5 })).toBe(
      new Intl.NumberFormat([], { minimumFractionDigits: 2 }).format(1.5)
    );
    for (const locales of [[], 'not a locale!']) {
      expect(formatIcu('Hi {name} ::', locales, { name: 'Ada' })).toBe(
        'Hi Ada ::'
      );
    }
    expect(() =>
      formatIcu('{n, number, ::.00}', 'not a locale!', { n: 1.5 })
    ).toThrow(RangeError);
  });

  it('formats a date with its own options only', () => {
    const d = new Date(Date.UTC(2020, 4, 6, 12));
    // An inherited option is not in the formatter's cache key, so a formatter
    // built with it would be shared with every date that has no options.
    const tree = [
      ['d', 'date', Object.create({ year: 'numeric' })],
    ] as unknown as MessageTree;
    expect(formatMessageTree(tree, 'en-TT', { d })).toBe(
      new Intl.DateTimeFormat('en-TT').format(d)
    );
  });

  it('formats a date in the time zone it is given, or in its own', () => {
    const d = new Date('2020-05-06T14:03:02Z');
    const own = { hour: 'numeric', minute: '2-digit' } as const;
    // An inherited time zone is not an option of the date.
    const inherited = Object.assign(
      Object.create({ timeZone: 'Pacific/Kiritimati' }),
      own
    );
    const format = (options: object, timeZone: string) =>
      formatMessageTree(
        [['d', 'time', options]] as unknown as MessageTree,
        'en-US',
        { d },
        { timeZone }
      );
    expect(format(inherited, 'UTC')).toBe('2:03 PM');
    expect(format(own, 'America/New_York')).toBe('10:03 AM');
    expect(format({ ...own, timeZone: 'Asia/Tokyo' }, 'UTC')).toBe('11:03 PM');
  });

  it('takes the hour of a `::j` skeleton from the locale Intl formats in', () => {
    const t = new Date(Date.UTC(2026, 0, 15, 14, 3));
    const format = (locales: string | string[]) =>
      formatIcu('{t, time, ::jmm}', locales, { t }, { timeZone: 'UTC' });
    expect(format('en')).toBe('2:03 PM');
    expect(format('de')).toBe('14:03');
    expect(format(['de', 'en'])).toBe('14:03');
    // Klingon has no locale data, so the list formats in German.
    expect(format(['tlh', 'de'])).toBe('14:03');
  });

  it('formats in the first locale of a list that Intl supports', () => {
    // Klingon has no locale data, so each list falls through to the next one.
    expect(
      formatMessageTree([['n', 'number']], ['tlh', 'de', 'en'], { n: 1.5 })
    ).toBe('1,5');
    expect(formatMessageTree([['n', 'number']], ['tlh'], { n: 1.5 })).toBe(
      formatMessageTree([['n', 'number']], 'tlh', { n: 1.5 })
    );
  });
});

describe('formatting context', () => {
  const d = new Date(Date.UTC(2025, 0, 15, 23, 30));
  const tree: MessageTree = [
    ['d', 'date', 'medium'],
    ' ',
    ['t', 'time', 'short'],
    ' ',
    ['p', 'number', 'percent'],
  ];
  const intl = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-US', options).format(d);

  it("merges each variable's formats over its style", () => {
    expect(
      formatMessageTree(
        tree,
        'en-US',
        { d, t: d, p: 0.125 },
        {
          formats: {
            d: { timeZone: 'Asia/Tokyo', calendar: 'japanese' },
            t: { timeZone: 'UTC', hourCycle: 'h23' },
            p: { maximumFractionDigits: 1 },
          },
        }
      )
    ).toBe(
      `${intl({ dateStyle: 'medium', timeZone: 'Asia/Tokyo', calendar: 'japanese' })} ${intl({ timeStyle: 'short', timeZone: 'UTC', hourCycle: 'h23' })} 12.5%`
    );
  });

  it("uses the default time zone where a variable's formats set none", () => {
    expect(
      formatMessageTree(
        tree,
        'en-US',
        { d, t: d, p: 1 },
        {
          formats: { t: { timeZone: 'UTC' } },
          timeZone: 'Asia/Tokyo',
        }
      )
    ).toBe(
      `${intl({ dateStyle: 'medium', timeZone: 'Asia/Tokyo' })} ${intl({ timeStyle: 'short', timeZone: 'UTC' })} 100%`
    );
  });

  // As in ICU, an argument without a style is in the medium style.
  it('formats a date or time without a style as the medium style', () => {
    for (const locale of ['en-US', 'de', 'ja']) {
      expect(
        formatMessageTree(
          [['d', 'date'], ' ', ['d', 'time']],
          locale,
          { d },
          { timeZone: 'UTC' }
        )
      ).toBe(
        `${new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(d)} ${new Intl.DateTimeFormat(locale, { timeStyle: 'medium', timeZone: 'UTC' }).format(d)}`
      );
    }
  });

  it('formats named date and time styles as Intl dateStyle and timeStyle', () => {
    for (const style of ['full', 'long', 'medium', 'short'] as const) {
      expect(
        formatMessageTree(
          [['d', 'date', style], ' ', ['d', 'time', style]],
          'en-US',
          { d },
          { timeZone: 'UTC' }
        )
      ).toBe(
        `${intl({ dateStyle: style, timeZone: 'UTC' })} ${intl({ timeStyle: style, timeZone: 'UTC' })}`
      );
    }
  });

  it('requires a currency for the currency style', () => {
    expect(() =>
      formatMessageTree([['t', 'number', 'currency']], 'en', { t: 5 })
    ).toThrow(
      'The variable "t" is formatted as currency, but no currency was given.'
    );
    expect(
      formatMessageTree(
        [['t', 'number', 'currency']],
        'en',
        { t: 5 },
        { formats: { t: { currency: 'EUR' } } }
      )
    ).toBe('€5.00');
  });

  it("reads only a variable's own formats", () => {
    expect(
      formatMessageTree(
        [['toString', 'number']],
        'en',
        { toString: 1234 },
        { formats: Object.create({ toString: { useGrouping: false } }) }
      )
    ).toBe('1,234');
  });
});

describe('empty branches', () => {
  // An empty branch adds no part, so a lone rich value is returned as is and
  // a tag callback receives no children, matching intl-messageformat.
  const rich = { rich: true };
  it.each([
    '{s, select, yes {} other {fallback}}{x}',
    '{n, plural, =1 {} other {fallback}}{x}',
    '{n, plural, one {} other {fallback}}{x}',
    '{n, selectordinal, one {} other {fallback}}{x}',
  ])('adds no part for an empty branch in %j', (message) => {
    const values = { s: 'yes', n: 1, x: rich };
    expect(formatIcu(message, 'en', values)).toBe(
      new IntlMessageFormat(message, 'en').format(values)
    );
    expect(formatMessageTree(icuToMessage(message).tree, 'en', values)).toBe(
      rich
    );
  });

  it('passes a tag callback no children for an empty branch', () => {
    const message = '<b>{s, select, yes {} other {fallback}}</b>';
    const values = { s: 'yes', b: (parts: unknown[]) => parts.length };
    expect(formatIcu(message, 'en', values)).toBe(0);
    expect(new IntlMessageFormat(message, 'en').format(values)).toBe(0);
    expect(formatMessageTree([['b', 'tag', '']], 'en', values)).toBe(0);
  });
});

describe('values', () => {
  it.each([
    ['true', true, 'true'],
    ['false', false, 'false'],
    ['a bigint', 12n, '12'],
    ['zero', 0, '0'],
    ['null', null, ''],
    ['undefined', undefined, ''],
  ])('renders %s as text, like a template literal', (_name, x, text) => {
    expect(formatMessageTree(['a ', ['x'], ' b'], 'en', { x })).toBe(
      `a ${text} b`
    );
    expect(formatMessageTree([['x']], 'en', { x })).toBe(text);
  });

  it('formats a Date in a date node, and as a short date and time elsewhere', () => {
    const due = new Date(Date.UTC(2026, 0, 15));
    expect(
      formatMessageTree([['d', 'date']], 'en', { d: due }, { timeZone: 'UTC' })
    ).toBe('Jan 15, 2026');
    expect(
      formatMessageTree(
        [['d', 'date']],
        'en',
        { d: due.getTime() },
        { timeZone: 'UTC' }
      )
    ).toBe('Jan 15, 2026');
    expect(
      formatMessageTree(['Due ', ['d']], 'de', { d: due }, { timeZone: 'UTC' })
    ).toBe('Due 15.01.26, 00:00');
    expect(
      formatMessageTree(
        ['Due ', ['d']],
        'de',
        { d: due },
        { timeZone: 'Asia/Tokyo' }
      )
    ).toBe('Due 15.01.26, 09:00');
  });

  it('formats a Date made in another realm', () => {
    const d: Date = runInNewContext('new Date(Date.UTC(2026, 0, 15))');
    expect(d instanceof Date).toBe(false);
    for (const tree of [[['d']], [['d', 'date', 'short']]] as const) {
      expect(formatMessageTree(tree, 'en', { d }, { timeZone: 'UTC' })).toMatch(
        /^1\/15\/26/
      );
    }
  });

  it.each([
    ['{n, number}', '1e400'],
    ['{n, number, ::scale/10}', 1e308],
    ['{n, number, ::scale/10}', 10n ** 400n],
  ])('throws for %s with %s, which Intl prints as ∞', (message, n) => {
    expect(() => formatIcu(message, 'en', { n })).toThrow(
      new RangeError('The variable "n" is too large for Intl to format.')
    );
  });

  it('formats ∞ itself, and a bigint of any size', () => {
    expect(formatIcu('{n, number, ::scale/10}', 'en', { n: Infinity })).toBe(
      '∞'
    );
    expect(formatIcu('{n, number}', 'en', { n: 10n ** 400n })).toMatch(
      /^10(,000){133}$/
    );
  });

  it.each([
    ['::numbering-system/bogus', 'bogus'],
    ['::numbering-system/roman', 'roman'],
  ])(
    'throws for %s, a numbering system Intl does not have',
    (skeleton, name) => {
      expect(() =>
        formatIcu(`{n, number, ${skeleton}}`, 'ar-EG', { n: 1 })
      ).toThrow(
        new RangeError(
          `The variable "n" has the numbering system "${name}", which Intl does not have.`
        )
      );
      expect(() =>
        formatMessageTree(
          [['n', 'number']],
          'en',
          { n: 1 },
          {
            formats: { n: { numberingSystem: name } },
          }
        )
      ).toThrow(RangeError);
    }
  );

  const NOT_NUMBERS = [
    '',
    'abc',
    '1,234',
    '0x10',
    null,
    undefined,
    true,
    new Date(0),
  ];
  it.each(NOT_NUMBERS)('takes no %j for a number or a plural', (n) => {
    const error = new TypeError(
      'The variable "n" must be a number, a bigint or a numeric string.'
    );
    expect(() => formatMessageTree([['n', 'number']], 'en', { n })).toThrow(
      error
    );
    expect(() =>
      formatMessageTree([['n', 'plural', { other: [0] }]], 'en', { n })
    ).toThrow(error);
  });

  it.each([
    ['1234.5', '1,234.5'],
    [' 12 ', '12'],
    [12n, '12'],
    [NaN, 'NaN'],
  ])('takes %s for a number and a plural', (n, text) => {
    expect(formatMessageTree([['n', 'number']], 'en', { n })).toBe(text);
    expect(
      formatMessageTree([['n', 'plural', { other: [0] }]], 'en', { n })
    ).toBe(text);
  });

  it.each(['', '1588807805123', '2026-01-15', null, undefined, true, 12n])(
    'takes no %s for a date or a time',
    (d) => {
      for (const kind of ['date', 'time'] as const) {
        expect(() => formatMessageTree([['d', kind]], 'en', { d })).toThrow(
          new TypeError('The variable "d" must be a Date or a number.')
        );
      }
    }
  );

  it.each([1, 1n, true, null, undefined, new Date(0)])(
    'takes no %s for a select',
    (s) => {
      expect(() =>
        formatMessageTree([['s', 'select', { other: 'x' }]], 'en', { s })
      ).toThrow(new TypeError('The variable "s" must be a string.'));
    }
  );

  it('prints an era or a time zone name alone, without the date Intl adds', () => {
    const d = new Date(Date.UTC(2026, 0, 15));
    const format = (fields: Intl.DateTimeFormatOptions) =>
      formatMessageTree(
        [['d', 'date', fields]],
        'en',
        { d },
        { timeZone: 'UTC' }
      );
    expect(format({ timeZoneName: 'long' })).toBe('Coordinated Universal Time');
    expect(format({ era: 'short' })).toBe('AD');
    expect(() => format({ era: 'short', timeZoneName: 'short' })).toThrow(
      RangeError
    );
  });

  it('keeps rich values and tag results as parts', () => {
    const element = { type: 'strong' };
    expect(formatMessageTree([['x']], 'en', { x: element })).toBe(element);
    expect(
      formatMessageTree(['Hi ', ['x'], '!'], 'en', { x: element })
    ).toEqual(['Hi ', element, '!']);
    expect(
      formatMessageTree(['Read the ', ['b', 'tag', 'terms']], 'en', {
        b: (parts) => ({ type: 'b', parts }),
      })
    ).toEqual(['Read the ', { type: 'b', parts: ['terms'] }]);
  });

  it('flattens the parts a tag formatter returns', () => {
    const element = { type: 'b' };
    // One part: the result is that part, not an array holding it.
    expect(
      formatMessageTree([['b', 'tag', 'hello']], 'en', { b: () => [element] })
    ).toBe(element);
    // A nested tag's parts reach the outer formatter one by one.
    const outer = vi.fn((parts: unknown[]) => parts);
    expect(
      formatMessageTree([['o', 'tag', [['i', 'tag', 'x']]]], 'en', {
        o: outer,
        i: () => [42, 43],
      })
    ).toEqual([42, 43]);
    expect(outer).toHaveBeenCalledWith([42, 43]);
  });

  it('formats ICU strings through formatIcu with the same value rules', () => {
    expect(formatIcu('a {x} b', 'en', { x: true })).toBe('a true b');
    expect(formatIcu('a {x} b', 'en', { x: false })).toBe('a false b');
  });
});
