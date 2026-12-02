import { WebCacheAdapter, type WebCacheLike } from '../caches/caches.js';
import { isHtmlContentType } from '../core/contentType.js';
import type {
  AssetBody,
  AssetStore,
  CacheStore,
  GTEdgeHandler,
  GTEdgeHandlerOptions,
} from '../core/types.js';
import {
  stripLeadingSlashes,
  stripSlashes,
  stripTrailingSlashes,
} from '../core/slashes.js';
import { createGTEdgeHandler } from '../handler/handler.js';

export type CloudflareFetcherLike = {
  fetch(request: Request): Promise<Response>;
};

export type CloudflareR2ObjectLike = {
  body: ReadableStream<Uint8Array>;
  size?: number;
  etag?: string;
  httpEtag?: string;
  httpMetadata?: { contentType?: string };
};

export type CloudflareR2BucketLike = {
  get(key: string): Promise<CloudflareR2ObjectLike | null>;
};

export type CloudflareExecutionContextLike = {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?(): void;
};

export type CloudflareEnvLike = object;

export type CloudflareAssetsStoreOptions = {
  assets: CloudflareFetcherLike;
  /** Archive of earlier deploys' chunks and headers, keyed by asset path without the leading slash. */
  r2?: CloudflareR2BucketLike;
  r2Prefix?: string;
  /** Origin for the `Request`s sent to the assets binding, which ignores it. */
  origin?: string;
};

export type CloudflareHandlerOptions = Omit<
  GTEdgeHandlerOptions,
  'store' | 'cache'
> & {
  assetsBinding?: string;
  r2Binding?: string;
  r2Prefix?: string;
  store?: AssetStore | ((env: CloudflareEnvLike) => AssetStore);
  cache?: 'default' | CacheStore | false;
};

const DEFAULT_ASSETS_BINDING = 'ASSETS';
const DEFAULT_ASSETS_ORIGIN = 'https://assets.gt-edge.invalid';
const MAX_ASSET_REDIRECTS = 2;

function isHtmlResponse(response: Response): boolean {
  return isHtmlContentType(response.headers.get('content-type'));
}

function discard(response: Response): void {
  response.body?.cancel().catch(() => undefined);
}

function toAssetBody(response: Response): AssetBody | null {
  if (!response.body) return null;
  const length = response.headers.get('content-length');
  return {
    body: response.body,
    contentType: response.headers.get('content-type') ?? undefined,
    etag: response.headers.get('etag') ?? undefined,
    size: length !== null && /^\d+$/.test(length) ? Number(length) : undefined,
  };
}

function r2ObjectToAssetBody(object: CloudflareR2ObjectLike): AssetBody {
  return {
    body: object.body,
    contentType: object.httpMetadata?.contentType,
    etag: object.httpEtag ?? object.etag,
    size: object.size,
  };
}

export class CloudflareAssetsStore implements AssetStore {
  readonly #assets: CloudflareFetcherLike;
  readonly #r2: CloudflareR2BucketLike | undefined;
  readonly #r2Prefix: string;
  readonly #origin: string;

  constructor(options: CloudflareAssetsStoreOptions) {
    this.#assets = options.assets;
    this.#r2 = options.r2;
    this.#r2Prefix = stripSlashes(options.r2Prefix ?? '');
    this.#origin = stripTrailingSlashes(
      options.origin ?? DEFAULT_ASSETS_ORIGIN
    );
  }

  async #fetchAsset(
    assetPath: string,
    allowHtml: boolean
  ): Promise<Response | null> {
    let target = new URL(this.#origin + assetPath);
    for (let attempt = 0; attempt <= MAX_ASSET_REDIRECTS; attempt++) {
      const response = await this.#assets.fetch(
        new Request(target, { method: 'GET', redirect: 'manual' })
      );
      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        discard(response);
        const next = new URL(location, target);
        if (next.origin !== target.origin) return null;
        target = next;
        continue;
      }
      if (!response.ok || (!allowHtml && isHtmlResponse(response))) {
        discard(response);
        return null;
      }
      return response;
    }
    return null;
  }

  #r2Key(assetPath: string): string {
    const key = stripLeadingSlashes(assetPath);
    return this.#r2Prefix ? `${this.#r2Prefix}/${key}` : key;
  }

  async #getR2(assetPath: string): Promise<CloudflareR2ObjectLike | null> {
    if (!this.#r2) return null;
    return this.#r2.get(this.#r2Key(assetPath));
  }

  async getChunk(assetPath: string): Promise<AssetBody | null> {
    const response = await this.#fetchAsset(assetPath, false);
    return response ? toAssetBody(response) : null;
  }

  async getDocument(assetPath: string): Promise<AssetBody | null> {
    const response = await this.#fetchAsset(assetPath, true);
    return response ? toAssetBody(response) : null;
  }

  async getHeader(assetPath: string): Promise<string | null> {
    const response = await this.#fetchAsset(assetPath, false);
    return response ? response.text() : null;
  }

  async getText(assetPath: string): Promise<string | null> {
    return this.getHeader(assetPath);
  }

  async getFallbackAsset(assetPath: string): Promise<AssetBody | null> {
    const archived = await this.#getR2(assetPath);
    return archived ? r2ObjectToAssetBody(archived) : null;
  }
}

export function createCloudflareAssetsStore(
  options: CloudflareAssetsStoreOptions
): CloudflareAssetsStore {
  return new CloudflareAssetsStore(options);
}

function isFetcher(value: unknown): value is CloudflareFetcherLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Partial<CloudflareFetcherLike>).fetch === 'function'
  );
}

function isR2Bucket(value: unknown): value is CloudflareR2BucketLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Partial<CloudflareR2BucketLike>).get === 'function'
  );
}

function readBinding(env: CloudflareEnvLike, name: string): unknown {
  return (env as Record<string, unknown>)[name];
}

function resolveDefaultCache(): CacheStore | false {
  const platformCache = (globalThis as { caches?: { default?: WebCacheLike } })
    .caches?.default;
  return platformCache ? new WebCacheAdapter(platformCache) : false;
}

/**
 * Cloudflare serves a matching static asset before invoking the Worker, which
 * would publish `_gt-headers/` and skip splicing, so set
 * `assets.run_worker_first` to `true` or to routes covering the chunk prefix,
 * the headers prefix and any SPA documents:
 *
 * ```jsonc
 * // wrangler.jsonc
 * {
 *   "main": "src/worker.ts",
 *   "assets": {
 *     "directory": "./dist",
 *     "binding": "ASSETS",
 *     "run_worker_first": true
 *     // or: "run_worker_first": ["/_gt/*", "/_gt-headers/*"]
 *   }
 * }
 * ```
 *
 * ```ts
 * // src/worker.ts, with `createCloudflareHandler` from `gt-edge/cloudflare`
 * export default createCloudflareHandler();
 * ```
 */
export function createCloudflareHandler(
  options: CloudflareHandlerOptions = {}
): {
  fetch(
    request: Request,
    env: CloudflareEnvLike,
    ctx?: CloudflareExecutionContextLike
  ): Promise<Response>;
} {
  const {
    assetsBinding = DEFAULT_ASSETS_BINDING,
    r2Binding,
    r2Prefix,
    store,
    cache = 'default',
    ...handlerOptions
  } = options;
  const handlers = new WeakMap<object, GTEdgeHandler>();
  let resolvedCache: CacheStore | false | undefined;

  const getAssets = (env: CloudflareEnvLike): CloudflareFetcherLike => {
    const assets = readBinding(env, assetsBinding);
    if (!isFetcher(assets)) {
      throw new Error(
        `gt-edge (cloudflare): the Worker has no \`${assetsBinding}\` assets binding. Add an \`assets\` block with \`binding: "${assetsBinding}"\` to the Wrangler configuration, or set \`assetsBinding\`.`
      );
    }
    return assets;
  };

  const getCache = (): CacheStore | false => {
    if (resolvedCache === undefined) {
      resolvedCache = cache === 'default' ? resolveDefaultCache() : cache;
    }
    return resolvedCache;
  };

  const getHandler = (env: CloudflareEnvLike): GTEdgeHandler => {
    const existing = handlers.get(env);
    if (existing) return existing;
    let resolvedStore: AssetStore;
    if (typeof store === 'function') {
      resolvedStore = store(env);
    } else if (store) {
      resolvedStore = store;
    } else {
      const r2 =
        r2Binding === undefined ? undefined : readBinding(env, r2Binding);
      if (r2Binding !== undefined && !isR2Bucket(r2)) {
        throw new Error(
          `gt-edge (cloudflare): the Worker has no \`${r2Binding}\` R2 bucket binding. Add it to the Wrangler configuration's \`r2_buckets\`, or remove \`r2Binding\`.`
        );
      }
      resolvedStore = createCloudflareAssetsStore({
        assets: getAssets(env),
        r2: isR2Bucket(r2) ? r2 : undefined,
        r2Prefix,
      });
    }
    const handler = createGTEdgeHandler({
      ...handlerOptions,
      store: resolvedStore,
      cache: getCache(),
    });
    handlers.set(env, handler);
    return handler;
  };

  return {
    async fetch(request, env, ctx) {
      const response = await getHandler(env).handle(request, {
        waitUntil: ctx ? (promise) => ctx.waitUntil(promise) : undefined,
      });
      if (response) return response;
      const assets = readBinding(env, assetsBinding);
      if (isFetcher(assets)) return assets.fetch(request);
      return new Response('Not Found', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    },
  };
}
