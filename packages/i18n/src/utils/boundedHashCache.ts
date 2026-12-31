const MAX_HASH_CACHE_SIZE = 5000;

export function createBoundedHashCache(
  compute: (key: string) => string,
  maxLength: number
): (key: string) => string {
  const cache = new Map<string, string>();
  return (key: string): string => {
    let hash = cache.get(key);
    if (hash === undefined) {
      hash = compute(key);
      if (key.length > maxLength) return hash;
      if (cache.size >= MAX_HASH_CACHE_SIZE) cache.clear();
      // A copy as the key: a short text sliced from a long one would keep the long one alive.
      cache.set(key.split('').join(''), hash);
    }
    return hash;
  };
}
