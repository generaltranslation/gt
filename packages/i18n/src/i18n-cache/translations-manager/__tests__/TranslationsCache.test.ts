import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ResourceCache } from '../ResourceCache';
import { TranslationsCache } from '../TranslationsCache';
import { hashContent } from '../../../utils/hashContent';
import { LookupOptions } from '../../../translation-functions/types/options';
import type { Content } from '@generaltranslation/format';

// Helper to build a key and hash for test messages
function makeKey<T extends Content>(
  content: T,
  options: LookupOptions = { $format: 'ICU' }
) {
  const hash = hashContent(content, options);
  return { content, options, hash };
}

// Helper to build a mock translateMany response
function mockTranslateManyResponse(
  entries: Array<{ hash: string; translation: string }>
) {
  const result: Record<string, { success: true; translation: string }> = {};
  for (const entry of entries) {
    result[entry.hash] = { success: true, translation: entry.translation };
  }
  return result;
}

describe('TranslationsCache', () => {
  let mockTranslateMany: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    mockTranslateMany = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ===== REGRESSION TESTS ===== //

  it('get() returns cached translation when init is pre-populated', () => {
    const { content, options, hash } = makeKey('Hello');
    const cache = new TranslationsCache({
      base: { [hash]: 'Bonjour' },
      translateMany: mockTranslateMany,
    });

    const result = cache.get({ content, options });
    expect(result).toBe('Bonjour');
    expect(mockTranslateMany).not.toHaveBeenCalled();
  });

  it('get() returns undefined on cache miss', () => {
    const { content, options } = makeKey('Hello');
    const cache = new TranslationsCache({
      base: {},
      translateMany: mockTranslateMany,
    });

    const result = cache.get({ content, options });
    expect(result).toBeUndefined();
  });

  it('miss() calls translateMany and returns the translation', async () => {
    const { content, options, hash } = makeKey('Hello');
    mockTranslateMany.mockResolvedValue(
      mockTranslateManyResponse([{ hash, translation: 'Bonjour' }])
    );

    const cache = new TranslationsCache({
      base: {},
      translateMany: mockTranslateMany,
    });

    const promise = cache.miss({ content, options });
    // Flush the batch timer
    vi.advanceTimersByTime(50);
    const result = await promise;

    expect(result).toBe('Bonjour');
    expect(mockTranslateMany).toHaveBeenCalledTimes(1);
  });

  it('miss() caches result so subsequent get() returns it', async () => {
    const { content, options, hash } = makeKey('Hello');
    mockTranslateMany.mockResolvedValue(
      mockTranslateManyResponse([{ hash, translation: 'Bonjour' }])
    );

    const cache = new TranslationsCache({
      base: {},
      translateMany: mockTranslateMany,
    });

    const promise = cache.miss({ content, options });
    vi.advanceTimersByTime(50);
    await promise;

    // Now get() should return the cached value
    const result = cache.get({ content, options });
    expect(result).toBe('Bonjour');
    expect(mockTranslateMany).toHaveBeenCalledTimes(1);
  });

  it('getInternalCache() returns a deep copy', () => {
    const content = {
      t: 'p',
      c: [{ t: 'strong', c: 'Hello' }],
    } satisfies Content;
    const cachedTranslation = {
      t: 'p',
      c: [{ t: 'strong', c: 'Bonjour' }],
    } satisfies Content;
    const { options, hash } = makeKey(content, { $format: 'JSX' });
    const cache = new TranslationsCache({
      base: { [hash]: cachedTranslation },
      translateMany: mockTranslateMany,
    });

    const internal = cache.getInternalCache();
    const internalTranslation = internal[hash] as typeof cachedTranslation;
    internalTranslation.c[0].c = 'Salut';

    expect(cache.get({ content, options })).toEqual({
      t: 'p',
      c: [{ t: 'strong', c: 'Bonjour' }],
    });
  });

  it('update() does not read or list the entries the cache already holds', () => {
    const held = makeKey('Hello');
    const added = makeKey('Goodbye');
    const operations: string[] = [];
    const base = new Proxy<Record<string, string>>(
      { [held.hash]: 'Bonjour' },
      {
        ownKeys(target) {
          operations.push('ownKeys');
          return Reflect.ownKeys(target);
        },
        get(target, hash, receiver) {
          operations.push(`get ${String(hash)}`);
          return Reflect.get(target, hash, receiver);
        },
      }
    );
    const cache = new TranslationsCache<string>({
      base,
      translateMany: mockTranslateMany,
    });

    cache.update({ [added.hash]: 'Au revoir' });

    expect(operations).toEqual([]);
    expect(cache.get(held)).toBe('Bonjour');
    expect(cache.get(added)).toBe('Au revoir');
  });

  it('get() returns a null written over an entry of the table it was given', () => {
    const key = makeKey('Hello', { $format: 'JSX' });
    const cache = new TranslationsCache<Content>({
      base: { [key.hash]: 'Bonjour' },
      translateMany: mockTranslateMany,
    });

    cache.update({ [key.hash]: null });

    expect(cache.get(key)).toBeNull();
    expect(cache.getInternalCache()).toEqual({ [key.hash]: null });
  });

  it('reads and merges its tables on engines without Object.hasOwn', () => {
    const held = makeKey('Hello', { $format: 'JSX' });
    const missing = makeKey('Thanks', { $format: 'JSX' });
    const hasOwn = Object.getOwnPropertyDescriptor(Object, 'hasOwn')!;
    // JavaScriptCore before iOS 15.4, which React Native can still run on.
    Reflect.deleteProperty(Object, 'hasOwn');
    try {
      const other = new TranslationsCache<Content>({
        base: { [missing.hash]: 'Merci' },
        translateMany: mockTranslateMany,
      });
      const cache = new TranslationsCache<Content>({
        base: { [held.hash]: 'Bonjour' },
        translateMany: mockTranslateMany,
      });
      cache.update({ [held.hash]: null });
      other.mergeLoaded(cache);

      expect(other.get(held)).toBeNull();
      expect(other.get(missing)).toBe('Merci');
    } finally {
      Object.defineProperty(Object, 'hasOwn', hasOwn);
    }
  });

  it('mergeLoaded() keeps only missing snapshot entries and copies each value once', () => {
    const shared = makeKey('Hello', { $format: 'JSX' });
    const written = makeKey('Goodbye', { $format: 'JSX' });
    const missing = makeKey('Thanks', { $format: 'JSX' });
    let copies = 0;
    const bonjour = new Proxy(
      { t: 'p', c: 'Bonjour' },
      {
        ownKeys(target) {
          copies++;
          return Reflect.ownKeys(target);
        },
      }
    );
    const other = new TranslationsCache<Content>({
      base: { [shared.hash]: 'Salut', [missing.hash]: 'Merci' },
      translateMany: mockTranslateMany,
    });
    other.update({ [written.hash]: 'Adieu', [missing.hash]: 'Merci bien' });
    const cache = new TranslationsCache<Content>({
      base: { [shared.hash]: bonjour },
      translateMany: mockTranslateMany,
    });
    cache.update({ [written.hash]: 'Au revoir' });

    other.mergeLoaded(cache);

    expect(other.getInternalCache()).toEqual({
      [shared.hash]: { t: 'p', c: 'Bonjour' },
      [written.hash]: 'Au revoir',
      [missing.hash]: 'Merci bien',
    });
    expect(copies).toBe(1);
  });

  // ===== NEW BEHAVIOR TESTS ===== //

  it('miss() batches multiple requests within BATCH_INTERVAL', async () => {
    const k1 = makeKey('Hello');
    const k2 = makeKey('Goodbye');

    mockTranslateMany.mockResolvedValue(
      mockTranslateManyResponse([
        { hash: k1.hash, translation: 'Bonjour' },
        { hash: k2.hash, translation: 'Au revoir' },
      ])
    );

    const cache = new TranslationsCache({
      base: {},
      translateMany: mockTranslateMany,
    });

    const p1 = cache.miss({ content: k1.content, options: k1.options });
    const p2 = cache.miss({ content: k2.content, options: k2.options });

    // Not called yet (waiting for batch interval)
    expect(mockTranslateMany).not.toHaveBeenCalled();

    vi.advanceTimersByTime(50);
    const [r1, r2] = await Promise.all([p1, p2]);

    expect(r1).toBe('Bonjour');
    expect(r2).toBe('Au revoir');
    // Both were sent in a single batch
    expect(mockTranslateMany).toHaveBeenCalledTimes(1);
  });

  it('keeps published translations when a pending batch completes', async () => {
    const saved = makeKey('Saved');
    const other = makeKey('Hello');
    mockTranslateMany.mockResolvedValue(
      mockTranslateManyResponse([
        { hash: saved.hash, translation: 'Auto' },
        { hash: other.hash, translation: 'Bonjour' },
      ])
    );
    const cache = new TranslationsCache<string>({
      base: {},
      translateMany: mockTranslateMany,
    });
    const pending = Promise.all([cache.miss(saved), cache.miss(other)]);
    vi.advanceTimersByTime(50);
    cache.mergeLoaded(
      new TranslationsCache<string>({
        base: { [saved.hash]: 'Publié' },
        translateMany: mockTranslateMany,
      })
    );

    expect(await pending).toEqual(['Publié', 'Bonjour']);
    expect(cache.get(saved)).toBe('Publié');
    expect(cache.get(other)).toBe('Bonjour');
    cache.replaceBase({});
    expect(cache.get(saved)).toBeUndefined();
  });

  it('miss() flushes immediately when batch reaches MAX_BATCH_SIZE (25)', async () => {
    const keys = Array.from({ length: 25 }, (_, i) => makeKey(`msg-${i}`));

    const responseEntries = keys.map((k) => ({
      hash: k.hash,
      translation: `translated-${k.content}`,
    }));
    mockTranslateMany.mockResolvedValue(
      mockTranslateManyResponse(responseEntries)
    );

    const cache = new TranslationsCache({
      base: {},
      translateMany: mockTranslateMany,
    });

    const promises = keys.map((k) =>
      cache.miss({ content: k.content, options: k.options })
    );

    // Should have flushed immediately without waiting for timer
    expect(mockTranslateMany).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(50);
    const results = await Promise.all(promises);
    expect(results[0]).toBe('translated-msg-0');
    expect(results[24]).toBe('translated-msg-24');
  });

  it('miss() honors custom batching config', async () => {
    const intervalKey = makeKey('Waiting');
    mockTranslateMany.mockResolvedValueOnce(
      mockTranslateManyResponse([
        { hash: intervalKey.hash, translation: 'En attente' },
      ])
    );
    const intervalCache = new TranslationsCache({
      base: {},
      translateMany: mockTranslateMany,
      batchConfig: { batchInterval: 10 },
    });
    const intervalPromise = intervalCache.miss({
      content: intervalKey.content,
      options: intervalKey.options,
    });

    vi.advanceTimersByTime(9);
    expect(mockTranslateMany).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    await expect(intervalPromise).resolves.toBe('En attente');
    expect(mockTranslateMany).toHaveBeenCalledTimes(1);

    const k1 = makeKey('Hello');
    const k2 = makeKey('Goodbye');
    mockTranslateMany.mockResolvedValueOnce(
      mockTranslateManyResponse([
        { hash: k1.hash, translation: 'Bonjour' },
        { hash: k2.hash, translation: 'Au revoir' },
      ])
    );
    const sizeCache = new TranslationsCache({
      base: {},
      translateMany: mockTranslateMany,
      batchConfig: { maxBatchSize: 2 },
    });

    const p1 = sizeCache.miss({
      content: k1.content,
      options: k1.options,
    });
    const p2 = sizeCache.miss({
      content: k2.content,
      options: k2.options,
    });

    expect(mockTranslateMany).toHaveBeenCalledTimes(2);
    await expect(Promise.all([p1, p2])).resolves.toEqual([
      'Bonjour',
      'Au revoir',
    ]);
  });

  it('miss() falls back to default batching values for invalid config', async () => {
    const intervalKey = makeKey('Invalid interval');
    mockTranslateMany.mockResolvedValueOnce(
      mockTranslateManyResponse([
        { hash: intervalKey.hash, translation: 'Intervalle invalide' },
      ])
    );

    const intervalCache = new TranslationsCache({
      base: {},
      translateMany: mockTranslateMany,
      batchConfig: { batchInterval: 0 },
    });
    const intervalPromise = intervalCache.miss({
      content: intervalKey.content,
      options: intervalKey.options,
    });

    vi.advanceTimersByTime(49);
    expect(mockTranslateMany).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    await expect(intervalPromise).resolves.toBe('Intervalle invalide');
    expect(mockTranslateMany).toHaveBeenCalledTimes(1);

    const sizeKey = makeKey('Invalid size');
    mockTranslateMany.mockResolvedValueOnce(
      mockTranslateManyResponse([
        { hash: sizeKey.hash, translation: 'Taille invalide' },
      ])
    );

    const sizeCache = new TranslationsCache({
      base: {},
      translateMany: mockTranslateMany,
      batchConfig: { maxBatchSize: 0.5, maxConcurrentRequests: 0.5 },
    });
    const sizePromise = sizeCache.miss({
      content: sizeKey.content,
      options: sizeKey.options,
    });

    vi.advanceTimersByTime(50);
    await expect(sizePromise).resolves.toBe('Taille invalide');
    expect(mockTranslateMany).toHaveBeenCalledTimes(2);
  });

  it('miss() maps $maxChars to maxChars metadata', async () => {
    const options: LookupOptions = {
      $format: 'ICU',
      $maxChars: 12,
    };
    const { content, hash } = makeKey('Hello', options);
    mockTranslateMany.mockResolvedValue(
      mockTranslateManyResponse([{ hash, translation: 'Bonjour' }])
    );

    const cache = new TranslationsCache({
      base: {},
      translateMany: mockTranslateMany,
    });

    const promise = cache.miss({ content, options });
    vi.advanceTimersByTime(50);
    await promise;

    expect(mockTranslateMany).toHaveBeenCalledWith({
      [hash]: {
        source: content,
        metadata: {
          hash,
          maxChars: 12,
          dataFormat: 'ICU',
        },
      },
    });
  });

  it('miss() rejects promise when translateMany throws', async () => {
    const { content, options } = makeKey('Hello');
    mockTranslateMany.mockRejectedValue(new Error('API error'));

    const cache = new TranslationsCache({
      base: {},
      translateMany: mockTranslateMany,
    });

    const promise = cache.miss({ content, options });
    vi.advanceTimersByTime(50);

    await expect(promise).rejects.toThrow('API error');
  });

  it('miss() rejects entry when translateMany returns success: false', async () => {
    const { content, options, hash } = makeKey('Hello');
    mockTranslateMany.mockResolvedValue({
      [hash]: { success: false, error: 'Translation failed' },
    });

    const cache = new TranslationsCache({
      base: {},
      translateMany: mockTranslateMany,
    });

    const promise = cache.miss({ content, options });
    vi.advanceTimersByTime(50);

    await expect(promise).rejects.toBe('Translation failed');
  });

  it('miss() deduplicates inflight requests for same key', async () => {
    const { content, options, hash } = makeKey('Hello');
    mockTranslateMany.mockResolvedValue(
      mockTranslateManyResponse([{ hash, translation: 'Bonjour' }])
    );

    const cache = new TranslationsCache({
      base: {},
      translateMany: mockTranslateMany,
    });

    // Two miss() calls for the same key before resolution
    const p1 = cache.miss({ content, options });
    const p2 = cache.miss({ content, options });

    vi.advanceTimersByTime(50);
    const [r1, r2] = await Promise.all([p1, p2]);

    expect(r1).toBe('Bonjour');
    expect(r2).toBe('Bonjour');
    // The base Cache class deduplicates inflight fallbacks,
    // so translateMany should only be called once
    expect(mockTranslateMany).toHaveBeenCalledTimes(1);
  });
});

describe('ResourceCache', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('ttl 0 expires immediately without reading the current time', async () => {
    const nowSpy = vi.spyOn(Date, 'now');
    const cache = new ResourceCache({
      ttl: 0,
      load: async () => 'loaded',
    });

    await expect(cache.getOrLoad('key')).resolves.toBe('loaded');
    expect(cache.get('key')).toBeUndefined();
    expect(nowSpy).not.toHaveBeenCalled();
  });
});
