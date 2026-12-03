import { describe, it, expect, vi } from 'vitest';
import { hashSource, hashString } from 'generaltranslation/id';
import { hashContent } from '../hashContent';
import { hashStringMessage } from '../../string/hashStringMessage';

vi.mock('generaltranslation/id', async (importOriginal) => {
  const id = await importOriginal<typeof import('generaltranslation/id')>();
  return {
    ...id,
    hashString: vi.fn(id.hashString),
  };
});

describe('hashContent', () => {
  // ===== REGRESSION ===== //

  it('produces consistent hashes for same input', () => {
    const hash1 = hashContent('Hello {name}!', {
      $format: 'ICU',
      $context: 'greeting',
    });
    const hash2 = hashContent('Hello {name}!', {
      $format: 'ICU',
      $context: 'greeting',
    });

    expect(hash1).toBe(hash2);
    expect(typeof hash1).toBe('string');
    expect(hash1.length).toBeGreaterThan(0);
  });

  // ===== NEW BEHAVIOR ===== //

  it('hashes an ICU string as written', () => {
    const source = 'Hello {_gt_, select, other {Ada}}!';

    expect(hashContent(source, { $format: 'ICU' })).toBe(
      hashSource({ source, dataFormat: 'ICU' })
    );
  });

  it('uses an explicit hash when provided', () => {
    expect(
      hashContent('Hello {name}!', {
        $format: 'ICU',
        $_hash: 'precomputed-hash',
      })
    ).toBe('precomputed-hash');
  });

  it('uses an explicit empty hash when provided', () => {
    expect(
      hashContent('Hello {name}!', {
        $format: 'ICU',
        $_hash: '',
      })
    ).toBe('');
  });

  it('pins hashes for negative maxChars and requiresReview false', () => {
    const hash = hashContent('Hello {name}!', {
      $format: 'ICU',
      $context: 'greeting',
      $maxChars: -10,
      $requiresReview: false,
    });

    expect(hash).toBe('bbf922aaa31b32e2');
    expect(hash).toBe(
      hashContent('Hello {name}!', {
        $format: 'ICU',
        $context: 'greeting',
        $maxChars: 10,
      })
    );
  });

  it('does not include custom id in calculated hashes', () => {
    const hash1 = hashContent('Hello {name}!', {
      $format: 'ICU',
      $id: 'first',
    });
    const hash2 = hashContent('Hello {name}!', {
      $format: 'ICU',
      $id: 'second',
    });

    expect(hash1).toBe(hash2);
  });

  it('caches repeated plain string and JSX tree hashes without calling hashString again', () => {
    const jsxTree = ['Hello ', { i: 1, k: 'name', v: 'v' as const }, '!'];
    vi.mocked(hashString).mockClear();

    const s1 = hashContent('Cached label text', { $format: 'JSX' });
    const s2 = hashContent('Cached label text', { $format: 'JSX' });
    const j1 = hashContent(jsxTree, { $format: 'JSX' });
    // Fresh object/array instance with identical structure (as React creates on re-render)
    const j2 = hashContent(['Hello ', { i: 99, k: 'name', v: 'v' }, '!'], {
      $format: 'JSX',
    });

    expect(s1).toBe(s2);
    expect(j1).toBe(j2);
    expect(hashString).toHaveBeenCalledTimes(2);
  });

  it('never collides distinct nested <Var>, <Plural>, <Select>, or element trees', () => {
    const cases = [
      ['Hello ', { i: 1, v: 'v' as const }],
      ['Hello ', { i: 1, k: 'first', v: 'v' as const }],
      ['Hello ', { i: 1, k: 'second', v: 'v' as const }],
      ['Hello ', { i: 1, v: 'n' as const }],
      [{ t: 'b', i: 1, c: 'Alpha' }],
      [{ t: 'b', i: 1, c: 'Beta' }],
      [
        {
          t: 'Plural',
          i: 1,
          d: {
            b: { one: ['1 cat'], other: ['cats'] },
            t: 'p' as const,
          },
        },
      ],
      [
        {
          t: 'Plural',
          i: 1,
          d: {
            b: { one: ['1 dog'], other: ['dogs'] },
            t: 'p' as const,
          },
        },
      ],
      [
        {
          t: 'Select',
          i: 1,
          d: {
            b: { a: 'Option A', other: 'Other' },
            t: 's' as const,
          },
        },
      ],
      [
        {
          t: 'Select',
          i: 1,
          d: {
            b: { a: 'Option B', other: 'Other' },
            t: 's' as const,
          },
        },
      ],
    ];

    const hashes = cases.map((source) => {
      const actual = hashContent(source, { $format: 'JSX' });
      const expected = hashSource({ source, dataFormat: 'JSX' });
      expect(actual).toBe(expected);
      return actual;
    });

    expect(new Set(hashes).size).toBe(cases.length);
  });

  it('normalizes branch key order and metadata options identically to hashSource', () => {
    const first = {
      t: 'Select',
      i: 1,
      d: { b: { a: 'Alpha', b: 'Beta', other: 'Other' }, t: 's' as const },
    };
    const reordered = {
      t: 'Select',
      i: 2,
      d: { b: { other: 'Other', b: 'Beta', a: 'Alpha' }, t: 's' as const },
    };

    const h1 = hashContent(first, { $format: 'JSX' });
    vi.mocked(hashString).mockClear();
    const h2 = hashContent(reordered, { $format: 'JSX' });
    expect(h2).toBe(h1);
    expect(hashString).not.toHaveBeenCalled();

    // Distinct formats/contexts/options must not collide
    const jsx = hashContent('CollisionCheck:a:b', { $format: 'JSX' });
    const icu = hashContent('CollisionCheck:a:b', { $format: 'ICU' });
    const withCtx = hashContent('CollisionCheck:a:b', {
      $format: 'JSX',
      $context: 'nav',
    });
    const withReview = hashContent('CollisionCheck:a:b', {
      $format: 'JSX',
      $requiresReview: true,
    });
    const withMax = hashContent('CollisionCheck:a:b', {
      $format: 'JSX',
      $maxChars: 12,
    });
    expect(new Set([jsx, icu, withCtx, withReview, withMax]).size).toBe(5);
  });

  it('bounds the cache size and skips caching overly long keys', () => {
    const longText = 'x'.repeat(2500);
    hashContent(longText, { $format: 'JSX' });
    vi.mocked(hashString).mockClear();
    hashContent(longText, { $format: 'JSX' });
    expect(hashString).toHaveBeenCalledOnce();

    // Fill past MAX_HASH_CACHE_SIZE (5000) so the cache clears and resets.
    for (let i = 0; i <= 5000; i++) {
      hashContent(`bounded-cache-entry-${i}`, { $format: 'JSX' });
    }
    vi.mocked(hashString).mockClear();

    // Entry 0 was cleared and must re-hash
    hashContent('bounded-cache-entry-0', { $format: 'JSX' });
    expect(hashString).toHaveBeenCalledOnce();
  });
});

describe('hashStringMessage', () => {
  it.each([
    { name: 'no metadata', options: {} },
    { name: 'context', options: { $context: 'navigation' } },
    { name: 'empty context', options: { $context: '' } },
    { name: 'negative max chars', options: { $maxChars: -12 } },
    { name: 'requires review', options: { $requiresReview: true } },
    {
      name: 'all persisted metadata',
      options: {
        $context: 'button',
        $maxChars: 20,
        $requiresReview: true,
      },
    },
  ] as const)('matches hashContent for $name', ({ options }) => {
    const message = 'Literal {name}: 你好';

    expect(hashStringMessage(message, options)).toBe(
      hashContent(message, { ...options, $format: 'STRING' })
    );
  });

  it('preserves an explicit hash, including an empty hash', () => {
    expect(hashStringMessage('Hello', { $_hash: 'compiled' })).toBe('compiled');
    expect(hashStringMessage('Hello', { $_hash: '' })).toBe('');
  });

  it('does not mix custom ids or interpolation variables into STRING hashes', () => {
    const expected = hashStringMessage('Hello {name}');

    expect(
      hashStringMessage('Hello {name}', {
        $id: 'custom',
        name: 'Ada',
      })
    ).toBe(expected);
  });
});
