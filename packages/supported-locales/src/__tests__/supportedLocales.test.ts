import { isValidLocale } from '@generaltranslation/format';
import { describe, expect, it } from 'vitest';
import { getSupportedLocale, listSupportedLocales } from '../index';

describe('@generaltranslation/supported-locales', () => {
  it('lists Esperanto as a supported locale', () => {
    expect(listSupportedLocales()).toContain('eo');
  });

  it('matches Esperanto locale requests to the supported language code', () => {
    expect(getSupportedLocale('eo')).toBe('eo');
    expect(getSupportedLocale('eo-US')).toBe('eo');
  });

  it('supports Omani Arabic', () => {
    expect(listSupportedLocales()).toContain('ar-OM');
    expect(getSupportedLocale('ar-OM')).toBe('ar-OM');
    expect(getSupportedLocale('ar-Arab-OM')).toBe('ar-OM');
  });

  it('accepts every listed locale and resolves it to a listed locale', () => {
    const supported = listSupportedLocales();
    const failing = supported.filter((locale) => {
      const resolved = getSupportedLocale(locale);
      return (
        !isValidLocale(locale) ||
        resolved === null ||
        !supported.includes(resolved)
      );
    });
    expect(failing).toEqual([]);
  });

  it('supports Greek (Greece)', () => {
    expect(listSupportedLocales()).toContain('el-GR');
    expect(getSupportedLocale('el-GR')).toBe('el-GR');
  });

  it('keeps Ancient Greek distinct from Modern Greek', () => {
    expect(listSupportedLocales()).toContain('grc');
    expect(getSupportedLocale('grc')).toBe('grc');
    expect(getSupportedLocale('grc-Grek-GR')).toBe('grc');
    expect(getSupportedLocale('el')).toBe('el');
  });

  it('supports Mexican English', () => {
    expect(listSupportedLocales()).toContain('en-MX');
    expect(getSupportedLocale('en-MX')).toBe('en-MX');
    expect(getSupportedLocale('en-Latn-MX')).toBe('en-MX');
  });

  it('supports Belarusian and Irish', () => {
    expect(getSupportedLocale('be')).toBe('be');
    expect(getSupportedLocale('be-BY')).toBe('be');
    expect(getSupportedLocale('ga')).toBe('ga');
    expect(getSupportedLocale('ga-IE')).toBe('ga');
  });

  it('keeps Latin-script Serbian distinct from Serbian', () => {
    expect(getSupportedLocale('sr-Latn')).toBe('sr-Latn');
    expect(getSupportedLocale('sr-Latn-RS')).toBe('sr-Latn');
    expect(getSupportedLocale('sr')).toBe('sr');
    expect(getSupportedLocale('sr-Cyrl')).toBe('sr');
  });
});
