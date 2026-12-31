import { describe, expect, it } from 'vitest';
import { copyJson } from '../copyJson';

describe('copyJson', () => {
  it('copies every array and object, and leaves the original as it was', () => {
    const original = {
      greeting: ['Hello, ', { t: 'b', c: ['world'] }, '!'],
      count: 2,
      missing: null,
    };

    const copy = copyJson(original);
    (copy.greeting[1] as { c: string[] }).c[0] = 'you';

    expect(copy).not.toBe(original);
    expect(copy.greeting).not.toBe(original.greeting);
    expect(original.greeting[1]).toEqual({ t: 'b', c: ['world'] });
    expect(copy).toEqual({
      greeting: ['Hello, ', { t: 'b', c: ['you'] }, '!'],
      count: 2,
      missing: null,
    });
  });

  it('keeps a key named __proto__ as a key', () => {
    const original = JSON.parse('{"__proto__": {"polluted": true}, "a": 1}');

    const copy = copyJson(original);

    expect(Object.keys(copy)).toEqual(['__proto__', 'a']);
    expect(Object.getPrototypeOf(copy)).toBe(Object.prototype);
    expect((copy as { polluted?: boolean }).polluted).toBeUndefined();
  });
});
