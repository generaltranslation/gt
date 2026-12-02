import {
  DEFAULT_MEMORY_CACHE_MAX_BYTES,
  DEFAULT_MEMORY_CACHE_MAX_ENTRIES,
} from '../core/constants.js';
import type { CacheStore, WaitUntilContext } from '../core/types.js';

function discardBody(response: Response): void {
  if (response.body && !response.bodyUsed) {
    response.body.cancel().catch(() => undefined);
  }
}

function isNoStore(response: Response): boolean {
  const cacheControl = response.headers.get('cache-control');
  return (
    cacheControl !== null && /(?:^|,)\s*no-store\s*(?:,|$)/i.test(cacheControl)
  );
}

export class NoopCache implements CacheStore {
  async match(_key: string, _request: Request): Promise<Response | undefined> {
    return undefined;
  }

  async put(
    _key: string,
    response: Response,
    _ctx?: WaitUntilContext
  ): Promise<void> {
    discardBody(response);
  }
}

export type WebCacheLike = {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
};

const CACHE_KEY_ORIGIN = 'https://gt-edge.internal';

function toCacheRequest(key: string): Request {
  return new Request(key.startsWith('/') ? `${CACHE_KEY_ORIGIN}${key}` : key);
}

export class WebCacheAdapter implements CacheStore {
  readonly #cache: WebCacheLike;

  constructor(cache: WebCacheLike) {
    this.#cache = cache;
  }

  async match(key: string, _request: Request): Promise<Response | undefined> {
    try {
      return (await this.#cache.match(toCacheRequest(key))) ?? undefined;
    } catch {
      return undefined;
    }
  }

  async put(
    key: string,
    response: Response,
    ctx?: WaitUntilContext
  ): Promise<void> {
    let pending: Promise<void>;
    try {
      pending = this.#cache
        .put(toCacheRequest(key), response)
        .catch(() => undefined);
    } catch {
      discardBody(response);
      return;
    }
    if (ctx?.waitUntil) {
      ctx.waitUntil(pending);
      return;
    }
    await pending;
  }
}

export type MemoryLruCacheOptions = {
  maxBytes?: number;
  maxEntries?: number;
};

type MemoryLruEntry = {
  body: Uint8Array<ArrayBuffer>;
  status: number;
  statusText: string;
  headers: Array<[string, string]>;
};

export class MemoryLruCache implements CacheStore {
  readonly #maxBytes: number;
  readonly #maxEntries: number;
  readonly #entries = new Map<string, MemoryLruEntry>();
  #byteSize = 0;

  constructor(options: MemoryLruCacheOptions = {}) {
    this.#maxBytes = options.maxBytes ?? DEFAULT_MEMORY_CACHE_MAX_BYTES;
    this.#maxEntries = options.maxEntries ?? DEFAULT_MEMORY_CACHE_MAX_ENTRIES;
  }

  get size(): number {
    return this.#entries.size;
  }

  get byteSize(): number {
    return this.#byteSize;
  }

  clear(): void {
    this.#entries.clear();
    this.#byteSize = 0;
  }

  async match(key: string, _request: Request): Promise<Response | undefined> {
    const entry = this.#entries.get(key);
    if (!entry) return undefined;
    this.#entries.delete(key);
    this.#entries.set(key, entry);
    return new Response(entry.body, {
      status: entry.status,
      statusText: entry.statusText,
      headers: entry.headers,
    });
  }

  async put(
    key: string,
    response: Response,
    _ctx?: WaitUntilContext
  ): Promise<void> {
    if (
      response.status !== 200 ||
      isNoStore(response) ||
      this.#maxEntries <= 0 ||
      this.#declaredLengthExceedsLimit(response)
    ) {
      discardBody(response);
      return;
    }
    const body = await this.#readWithinLimit(response);
    if (body === null) return;

    this.#remove(key);
    this.#entries.set(key, {
      body,
      status: response.status,
      statusText: response.statusText,
      headers: [...response.headers],
    });
    this.#byteSize += body.byteLength;
    this.#evict();
  }

  async #readWithinLimit(
    response: Response
  ): Promise<Uint8Array<ArrayBuffer> | null> {
    if (!response.body) return new Uint8Array(0);
    const reader = response.body.getReader();
    const pieces: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > this.#maxBytes) {
          await reader.cancel().catch(() => undefined);
          return null;
        }
        pieces.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const body = new Uint8Array(totalBytes);
    let offset = 0;
    for (const piece of pieces) {
      body.set(piece, offset);
      offset += piece.byteLength;
    }
    return body;
  }

  #declaredLengthExceedsLimit(response: Response): boolean {
    const length = response.headers.get('content-length');
    return length !== null && /^\d+$/.test(length)
      ? Number(length) > this.#maxBytes
      : false;
  }

  #remove(key: string): void {
    const existing = this.#entries.get(key);
    if (!existing) return;
    this.#entries.delete(key);
    this.#byteSize -= existing.body.byteLength;
  }

  #evict(): void {
    while (
      this.#entries.size > this.#maxEntries ||
      this.#byteSize > this.#maxBytes
    ) {
      const oldest = this.#entries.keys().next();
      if (oldest.done) return;
      this.#remove(oldest.value);
    }
  }
}
