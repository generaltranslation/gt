import { describe, it, expect } from 'vitest';
import {
  formatCutoff,
  formatDateTime,
  formatRelativeTimeFromDate,
} from '../core';
import { intlCache } from '../../cache/IntlCache';
import {
  _formatCurrency,
  _formatListToParts,
  _formatRelativeTime,
  _selectRelativeTimeUnit,
} from '../format';

describe('_formatListToParts', () => {
  it.each<[string, string[], string[], Intl.ListFormatOptions, string[]]>([
    ['an empty list', [], ['en'], {}, []],
    ['a single item', ['apple'], ['en'], {}, ['apple']],
    [
      'two items',
      ['apple', 'banana'],
      ['en'],
      {},
      ['apple', ' and ', 'banana'],
    ],
    [
      'three items',
      ['apple', 'banana', 'orange'],
      ['en'],
      {},
      ['apple', ', ', 'banana', ', and ', 'orange'],
    ],
    [
      'a disjunction',
      ['red', 'green', 'blue'],
      ['en'],
      { type: 'disjunction' },
      ['red', ', ', 'green', ', or ', 'blue'],
    ],
    [
      'units',
      ['1 km', '2 mi', '3 ft'],
      ['en'],
      { type: 'unit' },
      ['1 km', ', ', '2 mi', ', ', '3 ft'],
    ],
    [
      'the short style',
      ['first', 'second', 'third'],
      ['en'],
      { style: 'short' },
      ['first', ', ', 'second', ', & ', 'third'],
    ],
    [
      'the narrow style',
      ['A', 'B', 'C'],
      ['en'],
      { style: 'narrow' },
      ['A', ', ', 'B', ', ', 'C'],
    ],
    [
      'a short disjunction',
      ['a', 'b', 'c'],
      ['en'],
      { type: 'disjunction', style: 'short' },
      ['a', ', ', 'b', ', or ', 'c'],
    ],
    [
      'Spanish',
      ['manzana', 'plátano', 'naranja'],
      ['es'],
      {},
      ['manzana', ', ', 'plátano', ' y ', 'naranja'],
    ],
    [
      'French',
      ['pomme', 'banane', 'orange'],
      ['fr'],
      {},
      ['pomme', ', ', 'banane', ' et ', 'orange'],
    ],
    [
      'the first of several locales',
      ['item1', 'item2', 'item3'],
      ['es-ES', 'en-US'],
      {},
      ['item1', ', ', 'item2', ' e ', 'item3'],
    ],
    [
      'Spanish "and" before an "i" sound',
      ['Fernando', 'Isabel'],
      ['es'],
      {},
      ['Fernando', ' e ', 'Isabel'],
    ],
    [
      'Spanish "or" before an "o" sound',
      ['siete', 'ocho'],
      ['es'],
      { type: 'disjunction' },
      ['siete', ' u ', 'ocho'],
    ],
    [
      'Hebrew "and" before a Hebrew word',
      ['אבא', 'אמא'],
      ['he'],
      {},
      ['אבא', ' ו', 'אמא'],
    ],
  ])('formats %s', (_label, value, locales, options, expected) => {
    expect(_formatListToParts({ value, locales, options })).toEqual(expected);
  });

  it('chooses the connector from the text of a number item', () => {
    expect(
      _formatListToParts({
        value: [7, 8],
        locales: ['es'],
        options: { type: 'disjunction' },
      })
    ).toEqual([7, ' u ', 8]);
  });

  it('keeps every item when one is an empty string', () => {
    const object = { name: 'object' };
    const result = _formatListToParts({
      value: ['', object, 7],
      locales: ['en'],
      options: {},
    });

    expect(result).toEqual(['', ', ', object, ', and ', 7]);
    expect(result[2]).toBe(object);
  });

  it('preserves the identity and order of non-string items', () => {
    const object = { name: 'object' };
    const date = new Date('2023-01-01');
    const fn = () => 'hello';
    const value = ['string', 42, object, true, null, undefined, date, fn, 0];

    const result = _formatListToParts({ value, locales: ['en'], options: {} });

    expect(result).toHaveLength(value.length * 2 - 1);
    result.forEach((part, index) => {
      if (index % 2 === 0) expect(part).toBe(value[index / 2]);
      else expect(part).toBe(index === result.length - 2 ? ', and ' : ', ');
    });
  });
});

describe('_selectRelativeTimeUnit', () => {
  const baseDate = new Date('2026-06-15T12:00:00Z');
  const second = 1000;
  const minute = 60 * second;
  const hour = 60 * minute;
  const day = 24 * hour;

  it.each<[string, number, number, Intl.RelativeTimeFormatUnit]>([
    ['the same instant', 0, 0, 'second'],
    ['under a minute', -30 * second, -30, 'second'],
    ['under an hour', -5 * minute, -5, 'minute'],
    ['under a day', -3 * hour, -3, 'hour'],
    ['a future date', 3 * hour, 3, 'hour'],
    ['under a week', -5 * day, -5, 'day'],
    // Floors rather than rounding 3.5 days up to 4 days or a week.
    ['a partial day', -3.5 * day, -3, 'day'],
    ['exactly a week', -7 * day, -1, 'week'],
    ['under four weeks', -14 * day, -2, 'week'],
    // 28-29 days floor to 0 months, so they stay in weeks.
    ['28 days', -28 * day, -4, 'week'],
    ['29 days', -29 * day, -4, 'week'],
    ['30 days', -30 * day, -1, 'month'],
    ['under a year', -60 * day, -2, 'month'],
    // 360-364 days floor to 0 years, so they stay in months.
    ['362 days', -362 * day, -12, 'month'],
    ['over a year', -400 * day, -1, 'year'],
  ])('selects the unit for %s', (_label, offset, value, unit) => {
    const date = new Date(baseDate.getTime() + offset);
    expect(_selectRelativeTimeUnit(date, baseDate)).toEqual({ value, unit });
  });

  it.each([
    [-2 * hour, '2 hours ago'],
    [3 * day, 'in 3 days'],
    [-14 * day, '2 weeks ago'],
  ])('formats an offset of %d ms from the base date', (offset, expected) => {
    const date = new Date(baseDate.getTime() + offset);
    expect(
      formatRelativeTimeFromDate(date, { baseDate, locales: ['en'] })
    ).toBe(expected);
  });
});

describe('_formatRelativeTime', () => {
  it.each<[number, Intl.RelativeTimeFormatUnit, string, string]>([
    [-1, 'day', 'en', 'yesterday'],
    [2, 'hour', 'en', 'in 2 hours'],
    [-1, 'week', 'en', 'last week'],
    [0, 'day', 'en', 'today'],
    [-3, 'day', 'es', 'hace 3 días'],
  ])('formats %d %s in %s as %j', (value, unit, locale, expected) => {
    expect(
      _formatRelativeTime({ value, unit, locales: [locale], options: {} })
    ).toBe(expected);
  });
});

describe('_formatCurrency', () => {
  it.each<[Intl.NumberFormatOptions]>([
    [{ currency: 'USD' }],
    [{ style: 'percent' }],
  ])('formats the given currency with options %j', (options) => {
    expect(
      _formatCurrency({
        value: 5,
        currency: 'EUR',
        locales: ['en-US'],
        options,
      })
    ).toBe('€5.00');
  });
});

describe('the Intl cache', () => {
  it('formats a date in the time zone it is given', () => {
    const date = new Date('2020-05-06T14:03:02Z');
    const format = (zone: string) =>
      formatDateTime(date, {
        locales: 'en-US',
        timeStyle: 'short',
        timeZone: zone,
      });
    expect(format('America/New_York')).toBe('10:03 AM');
    expect(format('UTC')).toBe('2:03 PM');
  });

  it('shares one instance of a custom format', () => {
    expect(
      formatCutoff('Hello, world!', { locales: 'en-US', maxChars: 8 })
    ).toBe('Hello, …');
    expect(intlCache.get('CutoffFormat', 'en', { maxChars: 8 })).toBe(
      intlCache.get('CutoffFormat', 'en', { maxChars: 8 })
    );
  });
});
