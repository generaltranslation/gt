import type { Content } from '@generaltranslation/format';

// TODO: Add purge key/locks to prevent concurrent purges across tabs
// TODO: Add cache key/locks for non-atomic read-modify-write operations across tabs

// ===== Types ===== //

/** A cached translation entry with expiry metadata */
type CachedEntry = { t: Content; exp: number };

/** Stored entries as read back: localStorage is user-editable, so any JSON value. */
type StoredEntries = Record<string, unknown>;

// ===== Constants ===== //

const STORAGE_KEY_PREFIX = 'gt:tx:';
const PURGE_TIMESTAMP_PREFIX = 'gt:tx:purge:';
const FLUSH_INTERVAL = 500;
const DEFAULT_MAX_SIZE = 1_000_000; // ~1M characters (localStorage uses UTF-16)
const DEFAULT_TTL_MS = 86_400_000; // 24 hours
const DEFAULT_PURGE_INTERVAL_MS = 300_000; // 5 minutes
const PURGE_TARGET_RATIO = 0.8; // purge down to 80% of max

// Prevents interval leaks on HMR — keyed by storage key
const activeIntervals = new Map<string, ReturnType<typeof setInterval>>();

// ===== Class ===== //

/**
 * A localStorage-backed translation cache for a single locale.
 * Used in development mode only to persist runtime translations across page refreshes.
 *
 * Entries are stored with per-entry expiry timestamps and the cache is purged
 * when estimated size exceeds the configured maximum.
 */
export class LocalStorageTranslationCache {
  private _storageKey: string;
  private _writeBuffer: Record<string, Content> = {};
  private _flushTimer: ReturnType<typeof setTimeout> | null = null;
  private _estimatedSize: number = 0;
  private _maxSize: number;
  private _ttl: number;
  private _purgeInterval: number;
  private _purgeTimestampKey: string;

  /**
   * @param locale - The locale this cache is for
   * @param projectId - The project id (namespaces localStorage keys)
   * @param init - Optional initial translations to merge on top of localStorage data.
   *               init values take priority over stale localStorage entries.
   * @param maxSize - Maximum cache size in characters (default: ~1M)
   * @param ttl - TTL in milliseconds for each entry (default: 24 hours)
   * @param purgeInterval - Background purge check interval in ms (default: 5 min)
   */
  constructor({
    locale,
    projectId,
    init,
    maxSize,
    ttl,
    purgeInterval,
  }: {
    locale: string;
    projectId: string;
    init?: Record<string, Content>;
    maxSize?: number;
    ttl?: number;
    purgeInterval?: number;
  }) {
    this._storageKey = `${STORAGE_KEY_PREFIX}${projectId}:${locale}`;
    this._purgeTimestampKey = `${PURGE_TIMESTAMP_PREFIX}${projectId}:${locale}`;
    this._maxSize = maxSize ?? DEFAULT_MAX_SIZE;
    this._ttl = ttl ?? DEFAULT_TTL_MS;
    this._purgeInterval = purgeInterval ?? DEFAULT_PURGE_INTERVAL_MS;

    // Merge init values on top (init wins on conflict)
    if (init) {
      this.initStorage(init);
    }

    // Start background purge interval (clears any existing interval for HMR safety)
    if (activeIntervals.has(this._storageKey)) {
      clearInterval(activeIntervals.get(this._storageKey));
    }
    const intervalId = setInterval(
      () => this._backgroundPurge(),
      this._purgeInterval
    );
    activeIntervals.set(this._storageKey, intervalId);
  }

  /**
   * Returns the full translation map (cache + pending buffer writes).
   * Filters out expired entries. Buffer entries take priority.
   */
  getInternalCache(): Record<string, Content> {
    const now = Date.now();
    const cache = this._readFromStorage();
    const result: Record<string, Content> = {};

    for (const [key, entry] of Object.entries(cache)) {
      if (isUnexpiredEntry(entry, now)) {
        result[key] = entry.t;
      }
    }

    // Buffer entries are always fresh
    Object.assign(result, this._writeBuffer);
    return result;
  }

  /**
   * Queue a translation for writing to localStorage.
   * Writes are batched via a debounced flush.
   */
  write(hash: string, translation: Content): void {
    this._writeBuffer[hash] = translation;
    this._scheduleFlush();
  }

  /**
   * Remove specific entries from the cache by hash.
   */
  purge(hashes: string[]): void {
    const cache = this._readFromStorage();
    for (const hash of hashes) {
      delete cache[hash];
    }
    this._writeRaw(JSON.stringify(cache));
  }

  // ===== Private Methods ===== //

  /**
   * Schedule a flush of the write buffer.
   * Uses a leading throttle — the first write in a burst schedules a flush
   * after FLUSH_INTERVAL ms; subsequent writes before the timer fires are
   * batched into the same flush.
   */
  private _scheduleFlush(): void {
    if (this._flushTimer) return; // already scheduled
    this._flushTimer = setTimeout(() => {
      this._flushTimer = null;
      this._flush();
    }, FLUSH_INTERVAL);
  }

  /**
   * Merge the write buffer into the cache and persist to localStorage.
   * Purges before writing if estimated size exceeds max.
   */
  private _flush(): void {
    if (Object.keys(this._writeBuffer).length === 0) return;

    try {
      const cache = this._readFromStorage();
      const now = Date.now();

      // Purge if estimated size exceeds max
      if (this._estimatedSize > this._maxSize) {
        this._purgeCache(cache, now);
      }

      // Merge buffer entries with expiry
      const exp = now + this._ttl;
      for (const [key, value] of Object.entries(this._writeBuffer)) {
        cache[key] = { t: value, exp };
      }

      this._writeRaw(JSON.stringify(cache));
    } catch {
      // Silently fail
    }

    this._writeBuffer = {};
  }

  /**
   * Purge entries from the cache in place.
   * Phase 1: Remove expired entries.
   * Phase 2: If still over target, drop oldest entries by expiry time.
   */
  private _purgeCache(cache: StoredEntries, now: number): void {
    const keysBeforePurge = Object.keys(cache);
    if (keysBeforePurge.length === 0) return;

    const avgEntrySize = this._estimatedSize / keysBeforePurge.length;

    // Phase 1: Remove expired entries
    const remaining = deleteExpiredEntries(cache, now);

    // Phase 2: If still over target, drop oldest entries
    const targetSize = this._maxSize * PURGE_TARGET_RATIO;
    const maxEntries = Math.floor(targetSize / avgEntrySize);

    if (remaining.length > maxEntries) {
      remaining.sort((a, b) => a[1].exp - b[1].exp); // oldest first
      const toDrop = remaining.length - maxEntries;
      for (const [key] of remaining.slice(0, toDrop)) {
        delete cache[key];
      }
    }
  }

  /**
   * Background purge triggered by setInterval.
   * Checks the last purge timestamp to avoid redundant work across tabs,
   * then removes expired entries. Only writes back if something changed.
   * Timestamp is updated after the purge completes.
   */
  private _backgroundPurge(): void {
    try {
      // Check if a purge is needed (another tab may have purged recently)
      const raw = localStorage.getItem(this._purgeTimestampKey);
      const lastPurge = raw ? parseInt(raw, 10) : 0;
      const now = Date.now();

      if (now - lastPurge < this._purgeInterval) return;

      // Run TTL purge
      const cache = this._readFromStorage();
      const keysBefore = Object.keys(cache).length;

      deleteExpiredEntries(cache, now);

      // Only write back if something was actually purged
      if (Object.keys(cache).length < keysBefore) {
        this._writeRaw(JSON.stringify(cache));
      }

      // Update timestamp after purge completes
      localStorage.setItem(this._purgeTimestampKey, String(now));
    } catch {
      // Silently fail
    }
  }

  /**
   * Read and parse translations from localStorage.
   * Recalibrates estimated size as a side effect.
   * Returns empty object on any error (unavailable, corrupt data, etc.)
   */
  private _readFromStorage(): StoredEntries {
    try {
      const raw = localStorage.getItem(this._storageKey);
      if (!raw) {
        this._estimatedSize = 0;
        return {};
      }
      this._estimatedSize = raw.length;
      const parsed: unknown = JSON.parse(raw);
      // localStorage is user-editable; anything but a plain object is discarded.
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as StoredEntries)
        : {};
    } catch {
      this._estimatedSize = 0;
      return {};
    }
  }

  /**
   * Persist new entries to localStorage with expiry timestamps.
   * Reads current cache, merges buffer on top, writes back.
   */
  private initStorage(buffer: Record<string, Content>): void {
    try {
      const cache = this._readFromStorage();
      const exp = Date.now() + this._ttl;

      for (const [key, value] of Object.entries(buffer)) {
        cache[key] = { t: value, exp };
      }

      this._writeRaw(JSON.stringify(cache));
    } catch {
      // Silently fail — localStorage may be unavailable or full
    }
  }

  /**
   * Write a pre-serialized string to localStorage and recalibrate estimate.
   */
  private _writeRaw(serialized: string): void {
    try {
      localStorage.setItem(this._storageKey, serialized);
      this._estimatedSize = serialized.length;
    } catch {
      // Silently fail — localStorage may be unavailable or full
    }
  }
}

// ===== Helper Functions ===== //

/**
 * Whether a stored entry is a translation that has not expired. An entry
 * without a translation or a numeric `exp` (edited storage) counts as expired.
 */
function isUnexpiredEntry(entry: unknown, now: number): entry is CachedEntry {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    't' in entry &&
    'exp' in entry &&
    typeof entry.exp === 'number' &&
    entry.exp > now
  );
}

/**
 * Helper function deletes expired entries from a cache in place.
 * @returns The entries that remain
 */
function deleteExpiredEntries(
  cache: StoredEntries,
  now: number = Date.now()
): [string, CachedEntry][] {
  const remaining: [string, CachedEntry][] = [];
  for (const [key, entry] of Object.entries(cache)) {
    if (isUnexpiredEntry(entry, now)) {
      remaining.push([key, entry]);
    } else {
      delete cache[key];
    }
  }
  return remaining;
}
