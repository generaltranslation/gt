import { describe, expect, it } from 'vitest';
import {
  parseGlobPatterns,
  parseTypedLocale,
  validateLocale,
} from '../promptParsing.js';

describe('prompt parsing', () => {
  it('validates a locale', () => {
    expect(validateLocale('en')).toBe(true);
    expect(validateLocale('not_a_locale')).toBe(
      'Enter a valid locale (e.g., en)'
    );
  });

  it('accepts configured alias locales when given a custom mapping', () => {
    const customMapping = { french: { code: 'fr' } };
    expect(validateLocale('french')).not.toBe(true);
    expect(validateLocale('french', customMapping)).toBe(true);
    expect(parseTypedLocale('french', customMapping)).toBe('french');
  });

  it('parses typed locale tags without remapping them', () => {
    expect(parseTypedLocale(' zh-Hans-CN ')).toBe('zh-Hans-CN');
    expect(parseTypedLocale('')).toBeNull();
    expect(parseTypedLocale('   ')).toBeNull();
    expect(parseTypedLocale('not_a_locale')).toBeNull();
  });

  it('splits glob patterns on whitespace only', () => {
    expect(
      parseGlobPatterns('./{app,pages}/[locale]/*.json ./docs/[locale]/*.md')
    ).toEqual(['./{app,pages}/[locale]/*.json', './docs/[locale]/*.md']);
    expect(parseGlobPatterns('./{app,pages}/[locale]/*.json')).toEqual([
      './{app,pages}/[locale]/*.json',
    ]);
  });
});
