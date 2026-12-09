import { afterEach, describe, expect, it, vi } from 'vitest';
import { interpolateMessage } from '../interpolateMessage';
import { isEncodedTranslationOptions } from '../isEncodedTranslationOptions';
import { initializeI18nConfig } from '../../i18n-config/singleton-operations';

describe('interpolateMessage', () => {
  afterEach(() => Reflect.deleteProperty(globalThis, '__generaltranslation'));

  const formatIcu = (source: string, $locale: string, count: string) =>
    interpolateMessage({ source, options: { $format: 'ICU', $locale, count } });

  it('uses the mapped language for custom locale plural rules', () => {
    initializeI18nConfig({
      defaultLocale: 'brand-arabic',
      locales: ['brand-arabic'],
      customMapping: { 'brand-arabic': { code: 'ar' } },
    });
    expect(
      formatIcu(
        '{count, plural, zero {zero} one {one} two {two} few {few} many {many} other {other}}',
        'brand-arabic',
        '3'
      )
    ).toBe('few');
  });
  it.each([
    ['2', 'exact'],
    ['02', 'exact'],
    ['2.5', '2.5 items'],
  ])(
    'formats numeric-string plural %j instead of returning raw ICU',
    (count, expected) => {
      expect(
        formatIcu(
          '{count, plural, =2 {exact} one {one item} other {# items}}',
          'en-US',
          count
        )
      ).toBe(expected);
    }
  );

  it('matches an exact selector by number for a string value', () => {
    expect(
      formatIcu('{count, plural, =01 {one} other {# items}}', 'en-US', '1')
    ).toBe('one');
  });

  it('formats a time in the configured time zone', () => {
    initializeI18nConfig({ defaultLocale: 'en-US', timeZone: 'Asia/Tokyo' });
    try {
      expect(
        interpolateMessage({
          source: '{at, time, short}',
          target: '{at, time, short}',
          options: {
            $format: 'ICU',
            $locale: 'en-US',
            at: new Date('2020-05-06T14:03:02Z'),
          },
        })
      ).toBe('11:03 PM');
    } finally {
      Reflect.deleteProperty(globalThis, '__generaltranslation');
    }
  });

  it('formats missing translation fallback with the source locale', () => {
    expect(
      interpolateMessage({
        source: 'Value {n, number}',
        target: undefined,
        options: {
          $format: 'ICU',
          $locale: 'fr',
          n: 1234.5,
        },
        sourceLocale: 'en',
      })
    ).toBe('Value 1,234.5');
  });

  it('formats the source with the source locale when the ICU translation is malformed', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(
      interpolateMessage({
        source: 'Value {n, number}',
        target: 'Valeur {n, number',
        options: { $format: 'ICU', $locale: 'fr', n: 1234.5 },
        sourceLocale: 'en',
      })
    ).toBe('Value 1,234.5');
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('keeps the translation when the source cannot be formatted either', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const render = ($maxChars?: number) =>
      interpolateMessage({
        source: 'Hello {name}',
        target: 'Bonjour {name}',
        options: { $format: 'ICU', $locale: 'fr', $maxChars },
        sourceLocale: 'en',
      });
    expect(render()).toBe('Bonjour {name}');
    expect(render(9)).toBe('Bonjour\u202f…');
    warn.mockRestore();
  });

  it('warns once when the source is the malformed text', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const entry = 'Value {n, number';
    expect(
      interpolateMessage({
        source: entry,
        target: entry,
        options: { $format: 'ICU', $locale: 'en', n: 1 },
        sourceLocale: 'en',
      })
    ).toBe(entry);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('fills the variables of an ICU message and leaves a string as it is', () => {
    const render = ($format: 'ICU' | 'STRING') =>
      interpolateMessage({
        source: 'Hello {name}',
        options: { $format, $locale: 'en', name: 'Ada' },
      });
    expect(render('ICU')).toBe('Hello Ada');
    expect(render('STRING')).toBe('Hello {name}');
  });

  it('cuts an ICU message with the terminator of its locale, like a string', () => {
    const cut = ($format: 'ICU' | 'STRING') =>
      interpolateMessage({
        source: 'Hello world',
        target: 'Bonjour le monde',
        options: { $format, $locale: 'fr', $maxChars: 9 },
        sourceLocale: 'en',
      });
    expect(cut('ICU')).toBe('Bonjour\u202f…');
    expect(cut('ICU')).toBe(cut('STRING'));
  });

  function spyOnAliasResolution() {
    const config = initializeI18nConfig({
      defaultLocale: 'writer-en',
      locales: ['writer-en', 'reader-fr'],
      customMapping: {
        'writer-en': { code: 'en' },
        'reader-fr': { code: 'fr' },
      },
    });
    return vi.spyOn(config, 'resolveCanonicalLocale');
  }

  it.each([
    ['ICU', undefined, 'Bonjour le monde', ['reader-fr']],
    ['ICU', 9, 'Bonjour\u202f…', ['reader-fr']],
    ['ICU', 0, '', ['reader-fr']],
    ['ICU', -4, '…\u202fde', ['reader-fr']],
    ['STRING', undefined, 'Bonjour le monde', []],
    ['STRING', 9, 'Bonjour\u202f…', ['reader-fr']],
    ['STRING', 0, '', ['reader-fr']],
    ['STRING', -4, '…\u202fde', ['reader-fr']],
    ['I18NEXT', undefined, 'Bonjour le monde', []],
  ] as const)(
    'resolves the alias of a %s translation cut to %j once, only to format',
    ($format, $maxChars, expected, resolved) => {
      const resolve = spyOnAliasResolution();
      expect(
        interpolateMessage({
          source: 'Hello world',
          target: 'Bonjour le monde',
          options: { $format, $locale: 'reader-fr', $maxChars },
          sourceLocale: 'writer-en',
        })
      ).toBe(expected);
      expect(resolve.mock.calls).toEqual(resolved.map((alias) => [alias]));
    }
  );

  it('resolves an alias once when its translation fails and its source renders', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const resolve = spyOnAliasResolution();
    expect(
      interpolateMessage({
        source: 'Hello world',
        target: 'Bonjour {name',
        options: { $format: 'ICU', $locale: 'reader-fr' },
      })
    ).toBe('Hello world');
    expect(resolve.mock.calls).toEqual([['reader-fr']]);
    warn.mockRestore();
  });

  it('resolves each alias once when the translation and its source both fail', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const resolve = spyOnAliasResolution();
    expect(
      interpolateMessage({
        source: 'Hello {name}',
        target: 'Bonjour {name}',
        options: { $format: 'ICU', $locale: 'reader-fr', $maxChars: 9 },
        sourceLocale: 'writer-en',
      })
    ).toBe('Bonjour\u202f…');
    expect(resolve.mock.calls).toEqual([['reader-fr'], ['writer-en']]);
    warn.mockRestore();
  });
});

describe('isEncodedTranslationOptions', () => {
  it('accepts encoded empty source strings', () => {
    expect(isEncodedTranslationOptions({ $_hash: 'hash', $_source: '' })).toBe(
      true
    );
  });

  it('rejects non-string encoded fields', () => {
    expect(isEncodedTranslationOptions({ $_hash: {}, $_source: {} })).toBe(
      false
    );
  });
});
