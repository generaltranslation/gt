import { DEFAULT_HEADERS_PREFIX } from '../core/constants.js';
import type {
  CacheStore,
  GTSpliceManifest,
  LocaleResolver,
} from '../core/types.js';
import { createGTEdgeHandler } from '../handler/handler.js';
import { manifestFromStore } from '../manifest/manifest.js';
import {
  FetchAssetStore,
  WebCacheAdapter,
  type WebCacheLike,
} from '../stores/stores.js';

export type CloudflareAssetsBinding = {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
};
export type CloudflareWorkerEnv = { ASSETS: CloudflareAssetsBinding };
export type CloudflareExecutionContext = {
  waitUntil(promise: Promise<unknown>): void;
};
export type CloudflareHandlerOptions = {
  manifest?: GTSpliceManifest;
  manifestPath?: string;
  resolveLocale?: LocaleResolver;
  cache?: CacheStore | false;
  maxHeaderBytes?: number;
  cacheNamespace?: string;
};
export type CloudflareWorkerHandler = {
  fetch(
    request: Request,
    env: CloudflareWorkerEnv,
    ctx?: CloudflareExecutionContext
  ): Promise<Response>;
};

function defaultWorkerCache(): CacheStore | undefined {
  const cachesGlobal = (globalThis as { caches?: { default?: WebCacheLike } })
    .caches;
  return cachesGlobal?.default
    ? new WebCacheAdapter(cachesGlobal.default)
    : undefined;
}

export function createCloudflareHandler(
  options: CloudflareHandlerOptions = {}
): CloudflareWorkerHandler {
  const manifestPath =
    options.manifestPath ?? `${DEFAULT_HEADERS_PREFIX}/manifest.json`;
  let cachedManifest: Promise<GTSpliceManifest> | undefined;

  return {
    async fetch(request, env, ctx) {
      const store = new FetchAssetStore(env.ASSETS);
      const handler = createGTEdgeHandler({
        manifest:
          options.manifest ??
          (() =>
            (cachedManifest ??= manifestFromStore(store, manifestPath).catch(
              (error) => {
                cachedManifest = undefined;
                throw error;
              }
            ))),
        store,
        cache:
          options.cache === false
            ? undefined
            : (options.cache ?? defaultWorkerCache()),
        resolveLocale: options.resolveLocale,
        maxHeaderBytes: options.maxHeaderBytes,
        cacheNamespace: options.cacheNamespace,
      });

      const response = await handler.handle(
        request,
        ctx ? { waitUntil: (promise) => ctx.waitUntil(promise) } : undefined
      );
      return response ?? env.ASSETS.fetch(request);
    },
  };
}
