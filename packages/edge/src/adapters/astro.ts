import type {
  AssetStore,
  CacheStore,
  GTEdgeHandlerOptions,
  GTSpliceManifest,
} from '../core/types.js';
import { createGTEdgeHandler } from '../handler/handler.js';
import {
  localizeDocumentResponse,
  type LocalizeHtmlOptions,
} from '../html/localizeHtml.js';
import { manifestFromStore, manifestPathFor } from '../manifest/manifest.js';
import { createSplitAssetStore } from '../stores/splitStore.js';

export type AstroMiddlewareOptions = Omit<
  GTEdgeHandlerOptions,
  'store' | 'cache' | 'documents'
> &
  LocalizeHtmlOptions & {
    /** Reads the client build's chunks, and its headers and manifest unless `headersStore` is set. */
    store: AssetStore;
    /**
     * Reads `headersPrefix`'s contents, at paths without the prefix, from
     * outside the client build, because Astro's SSR adapters serve the
     * client directory before middleware runs.
     */
    headersStore?: AssetStore;
    cache?: CacheStore | false;
    /** Whether a page rendered under a locale prefix loads that locale's chunks. Defaults to true. */
    localizeDocuments?: boolean;
  };

/** The part of Astro's `APIContext` the middleware reads. */
export type AstroContextLike = {
  request: Request;
  locals?: {
    runtime?: { ctx?: { waitUntil?(promise: Promise<unknown>): void } };
  };
};

export type AstroMiddlewareNext = () => Promise<Response>;

export type AstroMiddleware = (
  context: AstroContextLike,
  next: AstroMiddlewareNext
) => Promise<Response>;

/**
 * Astro middleware (`onRequest`) that serves localized chunks, never serves
 * `headersPrefix`, and points a page rendered under a locale prefix at its
 * locale's chunks. Imports no Node.js built-in; `gt-edge/astro/integration`
 * reads the build from disk.
 */
export function createAstroMiddleware(
  options: AstroMiddlewareOptions
): AstroMiddleware {
  const {
    store: chunkStore,
    headersStore,
    cache,
    base,
    cspNonce,
    staticSlots,
    decodedBody,
    localizeDocuments = true,
    manifest,
    manifestPath,
    ...handlerOptions
  } = options;
  const store = headersStore
    ? createSplitAssetStore({
        chunks: chunkStore,
        headers: headersStore,
        headersPrefix: handlerOptions.headersPrefix,
      })
    : chunkStore;
  const manifestSource =
    manifest ??
    manifestFromStore(
      store,
      manifestPath ?? manifestPathFor(handlerOptions.headersPrefix)
    );
  const handler = createGTEdgeHandler({
    ...handlerOptions,
    manifest: manifestSource,
    store,
    cache,
    documents: false,
  });
  const reportError = (error: unknown) => {
    try {
      handlerOptions.hooks?.onError?.(error, undefined);
    } catch {
      // An observational hook must never break the page.
    }
  };

  return async (context, next) => {
    const waitUntil = context.locals?.runtime?.ctx?.waitUntil;
    const handled = await handler.handle(context.request, {
      waitUntil: waitUntil
        ? (promise) => waitUntil.call(context.locals?.runtime?.ctx, promise)
        : undefined,
    });
    if (handled) return handled;
    const response = await next();
    if (!localizeDocuments) return response;
    let current: GTSpliceManifest;
    try {
      current =
        typeof manifestSource === 'function'
          ? await manifestSource()
          : manifestSource;
    } catch (error) {
      reportError(error);
      return response;
    }
    return localizeDocumentResponse(context.request, response, current, {
      resolveLocale: handlerOptions.resolveLocale,
      base,
      cspNonce,
      staticSlots,
      decodedBody,
      onError: reportError,
    });
  };
}
