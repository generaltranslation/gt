import { describe, expect, it } from 'vitest';
import { intlCache, maxIntlCacheSize } from '../IntlCache';

describe('intlCache', () => {
  it('reuses instances for the same locale and options', () => {
    expect(intlCache.get('NumberFormat', 'en', { style: 'percent' })).toBe(
      intlCache.get('NumberFormat', 'en', { style: 'percent' })
    );
  });

  it('evicts the oldest instance once a constructor reaches its cap', () => {
    const first = intlCache.get('Locale', 'en-x-0');
    const second = intlCache.get('Locale', 'en-x-1');
    for (let index = 2; index <= maxIntlCacheSize; index++) {
      intlCache.get('Locale', `en-x-${index}`);
    }

    expect(intlCache.get('Locale', 'en-x-1')).toBe(second);
    expect(intlCache.get('Locale', 'en-x-0')).not.toBe(first);
  });

  it('keeps evicting the oldest instance after wrapping around', () => {
    const instances = Array.from(
      { length: 2 * maxIntlCacheSize + 1 },
      (_, index) => intlCache.get('Locale', `fr-x-${index}`)
    );

    expect(intlCache.get('Locale', `fr-x-${maxIntlCacheSize + 1}`)).toBe(
      instances[maxIntlCacheSize + 1]
    );
    expect(intlCache.get('Locale', `fr-x-${maxIntlCacheSize}`)).not.toBe(
      instances[maxIntlCacheSize]
    );
  });
});
