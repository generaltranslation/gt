import { describe, expect, it } from 'vitest';
import {
  formatCurrency,
  formatCutoff,
  formatDateTime,
  formatList,
  formatNum,
  formatRelativeTime,
  formatRelativeTimeFromDate,
  GTIntl,
} from '../index';
import {
  formatIcu,
  formatMessageTree,
  withDefaultDateStyle,
} from '../internal';
import { hostTimeZone } from '../utils/hostTimeZone';

const date = new Date('2020-05-06T14:03:02Z');

describe('the time zone of dates and times', () => {
  it('is the one given', () => {
    expect(
      formatDateTime(date, {
        locales: 'en-US',
        timeStyle: 'short',
        timeZone: 'America/New_York',
      })
    ).toBe('10:03 AM');
    expect(
      formatIcu('{at, time, short}', {
        locales: 'en-US',
        values: { at: date },
        timeZone: 'Asia/Tokyo',
      })
    ).toBe('11:03 PM');
    expect(
      new GTIntl({ timeZone: 'Asia/Tokyo' }).formatDateTime(date, {
        locale: 'en-US',
        timeStyle: 'short',
      })
    ).toBe('11:03 PM');
  });

  it("is the host's when none is given", () => {
    const expected = new Intl.DateTimeFormat('en-US', {
      timeStyle: 'short',
    }).format(date);
    expect(formatDateTime(date, { locales: 'en-US', timeStyle: 'short' })).toBe(
      expected
    );
    expect(
      formatIcu('{at, time, short}', {
        locales: 'en-US',
        values: { at: date },
      })
    ).toBe(expected);
    expect(new GTIntl().timeZone).toBe(hostTimeZone());
  });

  it("reads the host's time zone once", () => {
    const envZone = process.env.TZ;
    const zone = hostTimeZone();
    expect(zone).toBe(new Intl.DateTimeFormat().resolvedOptions().timeZone);
    try {
      process.env.TZ = zone === 'Asia/Tokyo' ? 'UTC' : 'Asia/Tokyo';
      expect(hostTimeZone()).toBe(zone);
    } finally {
      if (envZone === undefined) delete process.env.TZ;
      else process.env.TZ = envZone;
    }
  });
});

// `@generaltranslation/format` takes every argument; these resolve the rest.
describe('what a caller leaves out', () => {
  it('formats in the locale of the host, as Intl does, and assumes no language', () => {
    const locales = new Intl.DateTimeFormat().resolvedOptions().locale;
    expect(formatNum(1234.5)).toBe(formatNum(1234.5, { locales }));
    expect(formatCurrency(5, 'EUR')).toBe(
      formatCurrency(5, 'EUR', { locales })
    );
    expect(formatList(['a', 'b'])).toBe(formatList(['a', 'b'], { locales }));
    expect(formatRelativeTime(-1, 'day')).toBe(
      formatRelativeTime(-1, 'day', { locales })
    );
    expect(formatCutoff('Hello, world!', { maxChars: 8 })).toBe(
      formatCutoff('Hello, world!', { locales, maxChars: 8 })
    );
    expect(new GTIntl().defaultLocale).toBe(locales);
    expect(new GTIntl().locales).toEqual([]);
  });

  it('formats in the locales given', () => {
    expect(formatNum(1234.5, { locales: 'de' })).toBe('1.234,5');
    expect(
      formatCutoff('Bonjour, monde !', { locales: 'fr', maxChars: 9 })
    ).toBe('Bonjour\u202f…');
  });

  it('formats a message without variables', () => {
    expect(formatIcu('Hi')).toBe('Hi');
    expect(formatIcu('Hi {name}', { values: { name: 'Ada' } })).toBe('Hi Ada');
  });

  it('formats a message tree', () => {
    expect(
      formatMessageTree([['n', 'number']], {
        locales: 'en',
        values: { n: 1234.5 },
      })
    ).toBe('1,234.5');
    const at = [['at', 'time', 'short']] as const;
    const options = { locales: 'en-US', values: { at: date } };
    expect(
      formatMessageTree([...at], { ...options, timeZone: 'Asia/Tokyo' })
    ).toBe('11:03 PM');
    expect(formatMessageTree([...at], options)).toBe(
      new Intl.DateTimeFormat('en-US', { timeStyle: 'short' }).format(date)
    );
  });

  it('formats relative time from a GTIntl without a base date', () => {
    const hour = 60 * 60 * 1000;
    expect(
      new GTIntl({ defaultLocale: 'en' }).formatRelativeTimeFromDate(
        new Date(Date.now() - hour)
      )
    ).toBe('1 hour ago');
    expect(
      new GTIntl().formatRelativeTimeFromDate(new Date(3 * hour), {
        locale: 'en',
        baseDate: new Date(0),
      })
    ).toBe('in 3 hours');
  });

  it('compares a date with now, or with the base date', () => {
    const hour = 60 * 60 * 1000;
    expect(
      formatRelativeTimeFromDate(new Date(Date.now() - hour), { locales: 'en' })
    ).toBe('1 hour ago');
    expect(
      formatRelativeTimeFromDate(new Date(3 * hour), {
        locales: 'en',
        baseDate: new Date(0),
      })
    ).toBe('in 3 hours');
  });
});

describe('the default style of a <DateTime>', () => {
  it.each<[string, Intl.DateTimeFormatOptions, boolean]>([
    ['no options', {}, true],
    ['a time zone only', { timeZone: 'UTC' }, true],
    ['a date style', { dateStyle: 'short' }, false],
    ['a time style only', { timeStyle: 'short' }, false],
    ['one field', { hour: 'numeric' }, false],
  ])('with %s', (_name, options, defaulted) => {
    expect(withDefaultDateStyle(options)).toEqual(
      defaulted ? { ...options, dateStyle: 'medium' } : options
    );
  });
});
