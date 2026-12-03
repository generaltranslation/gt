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

const SYNTHETIC_ASSET_ORIGIN = 'https://assets.invalid';
const SYNTHETIC_CACHE_ORIGIN = 'https://gt-edge-cache.invalid';

const normalizePath = (p: string) => (p.startsWith('/') ? p : `/${p}`);
const toAssetBody = (v: MemoryAssetInput): AssetBody =>
  typeof v === 'string' || v instanceof Uint8Array ? { body: v } : v;
const stripSlashes = (value: string, leading: boolean) => {
  if (leading) {
    let i = 0;
    while (i < value.length && value.charCodeAt(i) === 47) i++;
    return i === 0 ? value : value.slice(i);
  }
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) end--;
  return end === value.length ? value : value.slice(0, end);
};

function parseOrigin(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid origin "${raw}".`);
  }
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    stripSlashes(parsed.pathname, false) !== ''
  ) {
    throw new Error(`Invalid origin "${raw}".`);
  }
  return parsed.origin;
}

type StoredMemoryAsset = {
  asset: AssetBody;
  buffered?: Promise<Uint8Array>;
};

export class MemoryAssetStore implements AssetStore {
  private readonly assets = new Map<string, StoredMemoryAsset>();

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
    const asset = toAssetBody(value);
    const stored =
      asset.body instanceof Uint8Array
        ? { ...asset, body: asset.body.slice() }
        : { ...asset };
    this.assets.set(normalizePath(path), { asset: stored });
  }

  delete(path: string): boolean {
    return this.assets.delete(normalizePath(path));
  }

  has(path: string): boolean {
    return this.assets.has(normalizePath(path));
  }

  async get(path: string, _request?: Request): Promise<AssetBody | null> {
    const entry = this.assets.get(normalizePath(path));
    if (entry === undefined) return null;
    if (entry.asset.body instanceof ReadableStream) {
      entry.buffered ??= new Response(entry.asset.body)
        .arrayBuffer()
        .then((buf) => new Uint8Array(buf));
      const bytes = await entry.buffered;
      entry.asset = { ...entry.asset, body: bytes };
      return { ...entry.asset, body: bytes.slice() };
    }
    return entry.asset.body instanceof Uint8Array
      ? { ...entry.asset, body: entry.asset.body.slice() }
      : { ...entry.asset };
  }
}

export class FetchAssetStore implements AssetStore {
  private readonly origin: string;

  constructor(
    private readonly fetcher: AssetFetcher,
    options: FetchAssetStoreOptions = {}
  ) {
    if (options.origin !== undefined) {
      this.origin = parseOrigin(options.origin);
    } else if (typeof fetcher === 'function') {
      throw new Error(
        'FetchAssetStore requires an explicit options.origin when used with a function fetcher.'
      );
    } else {
      this.origin = SYNTHETIC_ASSET_ORIGIN;
    }
  }

  async get(path: string, _request?: Request): Promise<AssetBody | null> {
    const normalized = normalizePath(path);
    const url = `${this.origin}${encodePathSegments(normalized)}`;
    const response =
      typeof this.fetcher === 'function'
        ? await this.fetcher(url)
        : await this.fetcher.fetch(url);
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
    this.origin =
      options.origin !== undefined
        ? parseOrigin(options.origin)
        : SYNTHETIC_CACHE_ORIGIN;
  }

  private cacheRequest(key: string): Request {
    return new Request(
      `${this.origin}/${encodePathSegments(stripSlashes(key, true))}`
    );
  }

  async get(key: string): Promise<Response | null> {
    return (await this.cache.match(this.cacheRequest(key))) ?? null;
  }

  async put(key: string, response: Response): Promise<void> {
    await this.cache.put(this.cacheRequest(key), response.clone());
  }
}
