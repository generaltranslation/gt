import { describe, expect, it } from 'vitest';
import { getLocaleProperties } from '@generaltranslation/format';
import {
  getConfiguredLocaleProperties,
  replaceLocalePlaceholders,
} from '../utils.js';

describe('getConfiguredLocaleProperties', () => {
  it('reports the locale exactly as configured, not the canonical tag', () => {
    expect(getLocaleProperties('fr-ca').code).toBe('fr-CA');
    expect(getConfiguredLocaleProperties('fr-ca').code).toBe('fr-ca');

    expect(getLocaleProperties('ja-jp').code).toBe('ja-JP');
    expect(getConfiguredLocaleProperties('ja-jp').code).toBe('ja-jp');
  });

  it('forwards the canonical codes of a tag that is already canonical', () => {
    expect(getConfiguredLocaleProperties('zh-Hans')).toMatchObject({
      code: 'zh-Hans',
      minimizedCode: 'zh',
      maximizedCode: 'zh-Hans-CN',
      languageCode: 'zh',
      scriptCode: 'Hans',
      regionCode: 'CN',
    });
  });

  it('leaves every other property canonical', () => {
    const props = getConfiguredLocaleProperties('fr-ca');

    expect(props.languageCode).toBe('fr');
    expect(props.regionCode).toBe('CA');
    expect(props.name).toBe(getLocaleProperties('fr-ca', 'en').name);
  });
});

describe('replaceLocalePlaceholders with configured locale properties', () => {
  it('substitutes {locale} with the configured tag', () => {
    const props = getConfiguredLocaleProperties('ja-jp');

    expect(replaceLocalePlaceholders('docs/{locale}/$1', props)).toBe(
      'docs/ja-jp/$1'
    );
    expect(replaceLocalePlaceholders('{localeCode}', props)).toBe('ja-jp');
  });

  it('still substitutes canonical values for explicitly-named properties', () => {
    const props = getConfiguredLocaleProperties('fr-ca');

    expect(
      replaceLocalePlaceholders('{languageCode}-{regionCode}', props)
    ).toBe('fr-CA');
  });
});
