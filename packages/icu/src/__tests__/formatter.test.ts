/**
 * Compatibility cases are adapted from the FormatJS intl-messageformat suite:
 * https://github.com/formatjs/formatjs/blob/75edf1cd6a7045475bb134daf62c686602c92547/packages/intl-messageformat/tests/index.test.ts
 * intl-messageformat is BSD-3-Clause licensed. See ../../THIRD_PARTY_NOTICES.md.
 */

import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { formatMessage } from '../index';

describe('formatMessage', () => {
  it('interpolates direct arguments without dropping zero', () => {
    expect(
      formatMessage('Hi {name}, count: {count}', 'en', {
        name: 'Ada',
        count: 0,
      })
    ).toBe('Hi Ada, count: 0');
  });

  it.each([
    [false, ''],
    [null, ''],
    [undefined, ''],
    [true, true],
    [0n, ''],
    [123n, 123n],
  ])('formats direct argument %s', (value, expected) => {
    expect(formatMessage('{value}', 'en', { value })).toBe(expected);
  });

  it('exposes the formatter parts return type honestly', () => {
    expectTypeOf(formatMessage('{value}', 'en', { value: true })).toBeUnknown();
  });

  it('preserves non-string values as parts like intl-messageformat', () => {
    const date = new Date(0);
    expect(
      formatMessage('before {value} after', 'en', { value: true })
    ).toEqual(['before ', true, ' after']);
    expect(
      formatMessage('before {value} after', 'en', { value: date })
    ).toEqual(['before ', date, ' after']);
    expect(formatMessage('{value}', 'en', { value: date })).toBe(date);
  });

  it('requires every referenced variable', () => {
    expect(() => formatMessage('Hello {name}', 'en')).toThrow(
      'variable "name" was not provided'
    );
  });

  it('reads inherited and proxy-backed variables like intl-messageformat', () => {
    const inherited = Object.create({
      name: 'Ada',
      count: '2',
      kind: 'yes',
    }) as Record<string, unknown>;

    expect(formatMessage('Hello {name}', 'en', inherited)).toBe('Hello Ada');
    expect(formatMessage('{count, number}', 'en', inherited)).toBe('2');
    expect(
      formatMessage(
        '{count, plural, one {one} other {# items}}',
        'en',
        inherited
      )
    ).toBe('2 items');
    expect(
      formatMessage('{kind, select, yes {yes} other {other}}', 'en', inherited)
    ).toBe('yes');

    const proxy = new Proxy<Record<string, unknown>>(
      {},
      {
        get: (_target, key) => (key === 'name' ? 'Grace' : undefined),
        has: (_target, key) => key === 'name',
      }
    );
    expect(formatMessage('Hello {name}', 'en', proxy)).toBe('Hello Grace');
  });

  it('does not require the ES2022 Object.hasOwn API', () => {
    const descriptor = Object.getOwnPropertyDescriptor(Object, 'hasOwn');
    Object.defineProperty(Object, 'hasOwn', {
      configurable: true,
      value: undefined,
    });

    try {
      expect(
        formatMessage('{kind, select, yes {Hi {name}} other {No}}', 'en', {
          kind: 'yes',
          name: 'Ada',
        })
      ).toBe('Hi Ada');
    } finally {
      if (descriptor) {
        Object.defineProperty(Object, 'hasOwn', descriptor);
      } else {
        Reflect.deleteProperty(Object, 'hasOwn');
      }
    }
  });

  it('selects exact and fallback branches without prototype collisions', () => {
    const message =
      '{value, select, constructor {ctor} __proto__ {proto} toString {string} other {fallback}}';
    expect(formatMessage(message, 'en', { value: 'constructor' })).toBe('ctor');
    expect(formatMessage(message, 'en', { value: '__proto__' })).toBe('proto');
    expect(formatMessage(message, 'en', { value: 'toString' })).toBe('string');
    expect(formatMessage(message, 'en', { value: 'missing' })).toBe('fallback');
  });

  it.each([
    ['ar', 0, 'zero'],
    ['ar', 1, 'one'],
    ['ar', 2, 'two'],
    ['ar', 4, 'few'],
    ['ar', 15, 'many'],
    ['ar', 100, 'other'],
  ])('uses %s cardinal plural rules for %d', (locale, count, expected) => {
    const message =
      '{count, plural, zero {zero} one {one} two {two} few {few} many {many} other {other}}';
    expect(formatMessage(message, locale, { count })).toBe(expected);
  });

  it('prefers exact plural matches and applies offsets to rules and pound', () => {
    const message =
      '{count, plural, offset:1 =0 {Nobody came} =1 {Only Ada came} one {Ada and one other} other {Ada and # others}}';
    expect(formatMessage(message, 'en', { count: 0 })).toBe('Nobody came');
    expect(formatMessage(message, 'en', { count: 1 })).toBe('Only Ada came');
    expect(formatMessage(message, 'en', { count: 2 })).toBe(
      'Ada and one other'
    );
    expect(formatMessage(message, 'en', { count: 5 })).toBe('Ada and 4 others');
  });

  it.each([
    [1, 'canonical'],
    ['1', 'canonical'],
    ['01', 'leading'],
    ['+1', 'positive'],
    [0, 'zero'],
    ['0', 'zero'],
    ['-0', 'negative zero'],
    ['-01', 'negative leading'],
  ])(
    'preserves raw exact plural selector matching for %j',
    (count, expected) => {
      const message =
        '{count, plural, =1 {canonical} =01 {leading} =+1 {positive} =0 {zero} =-0 {negative zero} =-01 {negative leading} other {other}}';

      expect(formatMessage(message, 'en', { count })).toBe(expected);
    }
  );

  it.each([
    ['2', '{count, plural, =2 {exact} other {# items}}', 'exact'],
    ['02', '{count, plural, =2 {exact} other {# items}}', '2 items'],
    [' 2 ', '{count, plural, =2 {exact} other {# items}}', '2 items'],
    ['1', '{count, plural, one {one item} other {# items}}', 'one item'],
    ['2.5', '{count, plural, one {one item} other {# items}}', '2.5 items'],
    ['', '{count, plural, one {one item} other {# items}}', '0 items'],
    [
      'not-a-number',
      '{count, plural, one {one item} other {# items}}',
      'NaN items',
    ],
  ])(
    'coerces plural string %j while preserving raw exact matching',
    (count, message, expected) => {
      expect(formatMessage(message, 'en', { count })).toBe(expected);
    }
  );

  it('uses ordinal plural rules', () => {
    const message =
      '{place, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}';
    expect(
      [1, 2, 3, 4, 11, 21].map((place) =>
        formatMessage(message, 'en', { place })
      )
    ).toEqual(['1st', '2nd', '3rd', '4th', '11th', '21st']);
  });

  it('preserves a plural value through tags but not nested selects', () => {
    const bold = ([value]: string[]) => `<b>${value}</b>`;
    expect(
      formatMessage('{count, plural, other {<b># items</b>}}', 'en', {
        count: 3,
        b: bold,
      })
    ).toBe('<b>3 items</b>');
    expect(
      formatMessage(
        '{count, plural, other {{kind, select, a {# items} other {none}}}}',
        'en',
        { count: 3, kind: 'a' }
      )
    ).toBe('# items');
  });

  it('flattens nested rich-text tag arrays without adding separators', () => {
    expect(
      formatMessage('hello <b>world<i>!</i> <br/> </b>', 'en', {
        b: (chunks: string[]) => ['<b>', ...chunks, '</b>'],
        i: (chunks: string[]) => `$$${chunks}$$`,
      })
    ).toBe('hello <b>world$$!$$ <br/> </b>');
  });

  it('preserves a falsy rich-text result', () => {
    expect(
      formatMessage('<value>ignored</value>', 'en', {
        value: () => 0,
      })
    ).toBe(0);
  });

  it('formats named number styles', () => {
    expect(formatMessage('{n, number}', 'en-US', { n: 123456.78 })).toBe(
      new Intl.NumberFormat('en-US').format(123456.78)
    );
    expect(
      formatMessage('{n, number, integer}', 'en-US', { n: 123456.78 })
    ).toBe('123,457');
    expect(formatMessage('{n, number, percent}', 'en-US', { n: 0.56 })).toBe(
      '56%'
    );
  });

  it('preserves unscaled numeric-string precision', () => {
    const value = '123456789012345678901234567890';
    const expected = '123,456,789,012,345,678,901,234,567,890';

    expect(formatMessage('{n, number}', 'en-US', { n: value })).toBe(expected);
    expect(formatMessage('{n, number, ::scale/0}', 'en-US', { n: value })).toBe(
      expected
    );
  });

  it('formats number skeleton precision, grouping, currency, and scale', () => {
    expect(
      formatMessage('{n, number, ::currency/CAD .0 group-off}', 'en-US', {
        n: 123456.78,
      })
    ).toMatch(/\$123456\.8/u);
    expect(
      formatMessage('{n, number, ::currency/GBP .0#}', 'en-US', {
        n: 123456.789,
      })
    ).toBe('£123,456.79');
    expect(
      formatMessage('{n, number, ::percent scale/0.01}', 'en-US', { n: 12.3 })
    ).toBe('12%');
    expect(formatMessage('{n, number, ::scale/0}', 'en-US', { n: 12.34 })).toBe(
      '12.34'
    );
  });

  it.each([
    ['scale', 3, '3'],
    ['scale/0x10', 3, '3'],
    ['scale/2foo', 3, '6'],
  ])('preserves FormatJS parsing of ::%s', (skeleton, value, expected) => {
    expect(
      formatMessage(`{n, number, ::${skeleton}}`, 'en-US', { n: value })
    ).toBe(expected);
  });

  it('formats minimum integer-width skeletons', () => {
    expect(
      formatMessage('{n, number, ::integer-width/*000}', 'en', { n: 7 })
    ).toBe('007');
  });

  it.each([
    ['000', 'exact integer digits'],
    ['##00', 'maximum integer digits'],
  ])('matches FormatJS rejection of integer-width/%s', (width, error) => {
    expect(() =>
      formatMessage(`{n, number, ::integer-width/${width}}`, 'en', { n: 7 })
    ).toThrow(error);
  });

  it('supports bigint number and plural formatting', () => {
    expect(
      formatMessage('Total: {total, number, ::currency/USD}', 'en-US', {
        total: 12345678901234567890n,
      })
    ).toContain('$12,345,678,901,234,567,890.00');
    expect(
      formatMessage('{count, plural, one {one} other {many}}', 'en', {
        count: 2n,
      })
    ).toBe('many');
    expect(() =>
      formatMessage('{value, number, ::scale/1.5}', 'en', { value: 2n })
    ).toThrow('Cannot apply fractional scale');
  });

  it('rejects unsafe bigint plural selection instead of losing precision', () => {
    const count = 1000000000000000001n;
    expect(
      formatMessage('{count, plural, other {# items}}', 'ru', { count })
    ).toBe(`${new Intl.NumberFormat('ru').format(count)} items`);

    expect(() =>
      formatMessage(
        '{count, plural, one {one} few {few} many {many} other {other}}',
        'ru',
        { count }
      )
    ).toThrow('outside the safe integer range');
  });

  it('formats date and time named styles', () => {
    const value = new Date('2020-05-06T14:03:02Z');
    expect(formatMessage('{d, date, full}', 'en-US', { d: value })).toBe(
      new Intl.DateTimeFormat('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      }).format(value)
    );
    expect(formatMessage('{d, time, short}', 'en-US', { d: value })).toBe(
      new Intl.DateTimeFormat('en-US', {
        hour: 'numeric',
        minute: 'numeric',
      }).format(value)
    );
  });

  it('formats date and locale-aware hour skeletons', () => {
    const value = new Date('2020-05-06T14:03:02Z');
    expect(formatMessage('{d, date, ::yyyyMMMdd}', 'en-US', { d: value })).toBe(
      new Intl.DateTimeFormat('en-US', {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
      }).format(value)
    );
    expect(formatMessage('{d, time, ::jjmmss}', 'de-DE', { d: value })).toBe(
      new Intl.DateTimeFormat('de-DE', {
        hourCycle: 'h23',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }).format(value)
    );
  });

  it.each([
    ['en-US', 'Ch', '2 PM'],
    ['en-US', 'hC', '2 PM'],
    ['en-US', 'Cj', '2 PM'],
    ['en-US', 'Jj', '02 PM'],
    ['en-US', 'jJ', '2 PM'],
    ['de-DE', 'hj', '14 Uhr'],
  ])(
    'preserves FormatJS hour skeleton ordering for %s ::%s',
    (locale, skeleton, expected) => {
      const value = new Date(2020, 4, 6, 14, 3, 2);
      expect(
        formatMessage(`{d, time, ::${skeleton}}`, locale, { d: value })
      ).toBe(expected);
    }
  );

  it('honors Unicode region overrides and sparse locale fallbacks', () => {
    const value = new Date(2020, 4, 6, 7, 3, 2);
    expect(
      formatMessage('{d, time, ::j}', 'en-u-rg-gbzzzz', { d: value })
    ).toBe('07');
    expect(
      formatMessage('{d, time, ::j}', 'en-GB-u-rg-uszzzz', { d: value })
    ).toBe('7 am');

    const locales: string[] = [];
    locales[1] = 'fr-FR';
    expect(formatMessage('{d, time, ::j}', locales, { d: value })).toBe('07 h');
    expect(() => formatMessage('{d, time, ::j}', [], { d: value })).toThrow();
  });

  it.each(['C', 'S', 'A'])(
    'preserves FormatJS handling of the %s date/time skeleton field',
    (field) => {
      const value = new Date('2020-05-06T14:03:02Z');
      expect(
        formatMessage(`{d, time, ::${field}}`, 'en-US', { d: value })
      ).toBe(new Intl.DateTimeFormat('en-US').format(value));
    }
  );

  it('reuses number formats and plural rules across calls', () => {
    const originalNumberFormat = Intl.NumberFormat;
    const originalDateTimeFormat = Intl.DateTimeFormat;
    const originalPluralRules = Intl.PluralRules;
    const numberFormat = vi.fn();
    const dateTimeFormat = vi.fn();
    const pluralRules = vi.fn();

    Object.defineProperties(Intl, {
      NumberFormat: {
        value: new Proxy(originalNumberFormat, {
          construct(target, args) {
            numberFormat();
            return Reflect.construct(target, args);
          },
        }),
      },
      DateTimeFormat: {
        value: new Proxy(originalDateTimeFormat, {
          construct(target, args) {
            dateTimeFormat();
            return Reflect.construct(target, args);
          },
        }),
      },
      PluralRules: {
        value: new Proxy(originalPluralRules, {
          construct(target, args) {
            pluralRules();
            return Reflect.construct(target, args);
          },
        }),
      },
    });

    try {
      const value = new Date('2020-05-06T14:03:02Z');
      const message =
        '{n, number} {n, number} {d, date, short} {d, date, short} ' +
        '{n, plural, one {# item} other {# items}} ' +
        '{n, plural, one {# item} other {# items}}';
      // No other test uses this locale, so no earlier call cached its
      // formatters.
      formatMessage(message, 'en-NZ', { n: 2, d: value });
      formatMessage(message, 'en-NZ', { n: 3, d: value });

      expect(numberFormat).toHaveBeenCalledTimes(1);
      // Date formatters capture the host time zone, so each call builds one.
      expect(dateTimeFormat).toHaveBeenCalledTimes(2);
      expect(pluralRules).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperties(Intl, {
        NumberFormat: { value: originalNumberFormat },
        DateTimeFormat: { value: originalDateTimeFormat },
        PluralRules: { value: originalPluralRules },
      });
    }
  });

  it('keeps locale lists that Intl treats differently apart', () => {
    const sparse: string[] = [];
    sparse[1] = 'fr-FR';
    formatMessage('{n, number}', sparse, { n: 1 });

    expect(() =>
      formatMessage('{n, number}', [undefined as unknown as string, 'fr-FR'], {
        n: 1,
      })
    ).toThrow(TypeError);
  });

  it('keeps a locale string apart from the list it serializes to', () => {
    formatMessage('{n, number}', ['fr-FR'], { n: 1 });

    expect(() => formatMessage('{n, number}', '["fr-FR"]', { n: 1 })).toThrow(
      RangeError
    );
  });

  it('keys a locale list by its entries, not its toJSON', () => {
    const locales = Object.assign(['zz', 'de-DE'], {
      toJSON() {
        return this[0];
      },
    });
    formatMessage('{n, number}', locales, { n: 1.5 });

    expect(formatMessage('{n, number}', 'zz', { n: 1.5 })).toBe(
      new Intl.NumberFormat('zz').format(1.5)
    );
  });

  it('accepts an Intl.Locale from untyped callers', () => {
    const locale = new Intl.Locale('fr') as unknown as string;
    expect(formatMessage('{n, number}', locale, { n: 1.5 })).toBe('1,5');
  });

  it('formats with the locales a call started with', () => {
    const locales = ['en-CA'];
    formatMessage('<b>x</b> {n, number}', locales, {
      n: 1.5,
      b: (parts: unknown[]) => {
        locales[0] = 'de-DE';
        return parts;
      },
    });

    expect(formatMessage('{n, number}', ['en-CA'], { n: 1.5 })).toBe('1.5');
  });

  it('preserves the actionable missing-Intl.PluralRules error contract', () => {
    const descriptor = Object.getOwnPropertyDescriptor(Intl, 'PluralRules');
    Object.defineProperty(Intl, 'PluralRules', {
      configurable: true,
      value: undefined,
    });

    try {
      expect.assertions(4);
      formatMessage('{count, plural, one {one} other {other}}', 'en', {
        count: 2,
      });
    } catch (error) {
      const formatError = error as Error & {
        code?: string;
        originalMessage?: string;
      };
      expect(formatError.message).toContain(
        'Intl.PluralRules is not available'
      );
      expect(formatError.message).toContain('@formatjs/intl-pluralrules');
      expect(formatError.code).toBe('MISSING_INTL_API');
      expect(formatError.originalMessage).toBe(
        '{count, plural, one {one} other {other}}'
      );
    } finally {
      if (descriptor) Object.defineProperty(Intl, 'PluralRules', descriptor);
    }
  });

  it('applies ICU apostrophe escaping', () => {
    expect(formatMessage("This '{isn''t}' obvious", 'en')).toBe(
      "This {isn't} obvious"
    );
    expect(formatMessage("'{name}'", 'en', { name: 'ignored' })).toBe('{name}');
  });
});
