import { INTERNAL_FETCH_HEADER } from '../core/constants.js';
import { encodePathSegments } from '../core/routing.js';
import type { AssetBody, AssetStore, CacheStore } from '../core/types.js';

export type MemoryAssetInput = string | Uint8Array | AssetBody;
export type AssetFetcher =
  | ((input: RequestInfo | URL, init?: RequestInit) => Promise<Response>)
  | { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };
export type FetchAssetStoreOptions = { origin?: string };
export type WebCacheLike = {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
};
export type WebCacheAdapterOptions = { origin?: string };

const normalizePath = (p: string) => (p.startsWith('/') ? p : `/${p}`);
const toAssetBody = (v: MemoryAssetInput): AssetBody =>
  typeof v === 'string' || v instanceof Uint8Array ? { body: v } : v;

export class MemoryAssetStore implements AssetStore {
  private readonly assets = new Map<string, AssetBody>();

  constructor(
    initial?:
      | Record<string, MemoryAssetInput>
      | ReadonlyMap<string, MemoryAssetInput>
  ) {
    const entries =
      initial instanceof Map
        ? initial.entries()
        : initial
          ? Object.entries(initial)
          : [];
    for (const [path, value] of entries) this.set(path, value);
  }

  set(path: string, value: MemoryAssetInput): void {
    this.assets.set(normalizePath(path), toAssetBody(value));
  }

  delete(path: string): boolean {
    return this.assets.delete(normalizePath(path));
  }

  has(path: string): boolean {
    return this.assets.has(normalizePath(path));
  }

  async get(path: string): Promise<AssetBody | null> {
    const entry = this.assets.get(normalizePath(path));
    if (entry === undefined) return null;
    return entry.body instanceof Uint8Array
      ? { ...entry, body: entry.body.slice() }
      : { ...entry };
  }
}

export class FetchAssetStore implements AssetStore {
  private readonly origin: string | undefined;

  constructor(
    private readonly fetcher: AssetFetcher,
    options: FetchAssetStoreOptions = {}
  ) {
    this.origin = options.origin?.replace(/\/+$/, '');
  }

  async get(path: string, request?: Request): Promise<AssetBody | null> {
    const normalized = normalizePath(path);
    const origin =
      this.origin ??
      (request ? new URL(request.url).origin : 'https://assets.invalid');
    const url = `${origin}${encodePathSegments(normalized)}`;
    const init: RequestInit = { headers: { [INTERNAL_FETCH_HEADER]: '1' } };
    const response =
      typeof this.fetcher === 'function'
        ? await this.fetcher(url, init)
        : await this.fetcher.fetch(url, init);
    if (!response.ok) {
      response.body?.cancel().catch(() => undefined);
      if (response.status === 404) return null;
      throw new Error(
        `Asset store returned HTTP ${response.status} for "${normalized}".`
      );
    }
    return {
      body: response.body ?? new Uint8Array(),
      contentType: response.headers.get('content-type') ?? undefined,
      etag: response.headers.get('etag') ?? undefined,
    };
  }
}

export class WebCacheAdapter implements CacheStore {
  private readonly origin: string;

  constructor(
    private readonly cache: WebCacheLike,
    options: WebCacheAdapterOptions = {}
  ) {
    this.origin = (options.origin ?? 'https://gt-edge-cache.invalid').replace(
      /\/+$/,
      ''
    );
  }

  private cacheRequest(key: string): Request {
    return new Request(
      `${this.origin}/${encodePathSegments(key.replace(/^\/+/, ''))}`
    );
  }

  async get(key: string): Promise<Response | null> {
    return (await this.cache.match(this.cacheRequest(key))) ?? null;
  }

  async put(key: string, response: Response): Promise<void> {
    await this.cache.put(this.cacheRequest(key), response.clone());
  }
}
