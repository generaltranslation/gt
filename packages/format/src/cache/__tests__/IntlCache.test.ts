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
    for (let index = 1; index <= maxIntlCacheSize; index++) {
      intlCache.get('Locale', `en-x-${index}`);
    }

    expect(intlCache.get('Locale', `en-x-${maxIntlCacheSize}`)).toBe(
      intlCache.get('Locale', `en-x-${maxIntlCacheSize}`)
    );
    expect(intlCache.get('Locale', 'en-x-0')).not.toBe(first);
  });
});
