import { dedupePending } from './utils/dedupePending';

export type ResourceCacheEntry<Value> = {
  expiresAt: number;
  value: Value;
};

export class ResourceCache<Key extends string, Value> {
  private cache = new Map<Key, ResourceCacheEntry<Value>>();
  private pendingLoads = new Map<Key, Promise<Value>>();
  // The keys whose value came from the loader: set() can also put one in the cache.
  private loadedKeys = new Set<Key>();
  private loadResource: (key: Key) => Promise<Value>;
  private onReplace?: (replaced: Value, loaded: Value) => Value;
  private onLoad?: (key: Key) => void;
  private ttl: number;

  constructor({
    load,
    onReplace,
    onLoad,
    ttl,
  }: {
    load: (key: Key) => Promise<Value>;
    /** Merges the loaded value with one that was set before or during the load. */
    onReplace?: (replaced: Value, loaded: Value) => Value;
    /** Called once a loaded value is in the cache. */
    onLoad?: (key: Key) => void;
    ttl: number | null;
  }) {
    this.loadResource = load;
    this.onReplace = onReplace;
    this.onLoad = onLoad;
    this.ttl = ttl === null ? -1 : ttl;
  }

  public get(key: Key): Value | undefined {
    const entry = this.cache.get(key);
    if (!entry || this.isExpired(entry)) {
      return undefined;
    }

    return entry.value;
  }

  public set(
    key: Key,
    value: Value,
    { expiresAt = this.getExpiresAt() }: { expiresAt?: number } = {}
  ): void {
    this.loadedKeys.delete(key);
    this.cache.set(key, {
      expiresAt,
      value,
    });
  }

  public delete(key: Key): void {
    this.loadedKeys.delete(key);
    this.cache.delete(key);
  }

  public async getOrLoad(key: Key): Promise<Value> {
    return this.get(key) ?? (await this.load(key));
  }

  /** Like getOrLoad(), but a value that was only set() is loaded and replaced: it may be part of what the loader returns. */
  public async getLoaded(key: Key): Promise<Value> {
    return this.peekLoaded(key) ?? (await this.load(key));
  }

  /** The value the loader loaded, while it has not expired: a value that was only set() may be part of it. */
  public peekLoaded(key: Key): Value | undefined {
    return this.loadedKeys.has(key) ? this.get(key) : undefined;
  }

  private load(key: Key): Promise<Value> {
    return dedupePending(this.pendingLoads, key, () =>
      // The entry expiry is computed when the load resolves, not when it starts
      this.loadResource(key).then((loaded) => {
        const replaced = this.get(key);
        const value =
          replaced !== undefined && this.onReplace
            ? this.onReplace(replaced, loaded)
            : loaded;
        this.set(key, value);
        this.loadedKeys.add(key);
        this.onLoad?.(key);
        return value;
      })
    );
  }

  private getExpiresAt(): number {
    // Avoid Date.now() for Next.js Cache Components; Next handles caching.
    return this.ttl <= 0 ? this.ttl : Date.now() + this.ttl;
  }

  private isExpired(entry: ResourceCacheEntry<Value>): boolean {
    // Avoid Date.now() for Next.js Cache Components; Next handles caching.
    if (entry.expiresAt === 0) return true;
    return entry.expiresAt > 0 && entry.expiresAt < Date.now();
  }
}
