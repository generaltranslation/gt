import type {
  AssetStore,
  CacheStore,
  GTEdgeHandleContext,
  GTEdgeHandlerOptions,
  GTSpliceManifest,
  MaybePromise,
} from '../core/types.js';
import { createGTEdgeHandler } from '../handler/handler.js';
import {
  localizeDocumentResponse,
  type LocalizeHtmlOptions,
} from '../html/localizeHtml.js';
import { manifestFromStore, manifestPathFor } from '../manifest/manifest.js';
import { createSplitAssetStore } from '../stores/splitStore.js';

export type TanStackStartProxyOptions = Omit<
  GTEdgeHandlerOptions,
  'store' | 'cache' | 'documents'
> &
  LocalizeHtmlOptions & {
    /** Where the client build's chunks are read from, and its headers and manifest unless `headersStore` is set. */
    store: AssetStore;
    /**
     * Where `headersPrefix`'s contents are read from, at paths without the
     * prefix, such as the directory `gtEdgeVite({ headersRoot })` moves them
     * to, outside the client build that hosts serve.
     */
    headersStore?: AssetStore;
    cache?: CacheStore | false;
    /**
     * Whether a document rendered for a locale other than the default one
     * loads that locale's chunks. Defaults to true.
     */
    localizeDocuments?: boolean;
  };

export type TanStackStartFetch<TArgs extends unknown[]> = (
  request: Request,
  ...args: TArgs
) => MaybePromise<Response>;

export type TanStackStartProxy = {
  /** Serves a `chunkPrefix` request, or returns null for TanStack Start to render. */
  handle(request: Request, ctx?: GTEdgeHandleContext): Promise<Response | null>;
  /** Points a rendered document's chunk URLs at its locale's copies. */
  localizeResponse(request: Request, response: Response): Promise<Response>;
  /** TanStack Start's `fetch`, serving localized chunks and localizing documents. */
  wrapFetch<TArgs extends unknown[]>(
    fetch: TanStackStartFetch<TArgs>
  ): (request: Request, ...args: TArgs) => Promise<Response>;
};

function findWaitUntil(
  args: readonly unknown[]
): GTEdgeHandleContext['waitUntil'] {
  for (const arg of args) {
    if (typeof arg !== 'object' || arg === null) continue;
    const candidate = arg as { waitUntil?: unknown };
    if (typeof candidate.waitUntil === 'function') {
      const waitUntil = candidate.waitUntil as (
        promise: Promise<unknown>
      ) => void;
      return (promise) => waitUntil.call(arg, promise);
    }
  }
  return undefined;
}

/**
 * Serves a TanStack Start app's localized chunks in front of its server
 * `fetch`: `chunkPrefix` requests are spliced, `headersPrefix` is never
 * served, and a document rendered under a locale prefix (`/fr/…`) loads
 * that locale's chunks. The URL names the locale, so nothing varies by
 * cookie. Imports no Node.js built-in.
 */
export function createTanStackStartProxy(
  options: TanStackStartProxyOptions
): TanStackStartProxy {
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
  const reportError = (error: unknown) => {
    try {
      handlerOptions.hooks?.onError?.(error, undefined);
    } catch {
      // An observational hook must never break the page.
    }
  };
  const manifestSource =
    manifest ??
    manifestFromStore(
      store,
      manifestPath ?? manifestPathFor(handlerOptions.headersPrefix)
    );
  const loadManifest = async (): Promise<GTSpliceManifest> =>
    typeof manifestSource === 'function' ? manifestSource() : manifestSource;
  const handler = createGTEdgeHandler({
    ...handlerOptions,
    manifest: manifestSource,
    store,
    cache,
    documents: false,
  });

  const localizeResponse = async (
    request: Request,
    response: Response
  ): Promise<Response> => {
    if (!localizeDocuments) return response;
    let current: GTSpliceManifest;
    try {
      current = await loadManifest();
    } catch (error) {
      reportError(error);
      return response;
    }
    return localizeDocumentResponse(request, response, current, {
      resolveLocale: handlerOptions.resolveLocale,
      base,
      cspNonce,
      staticSlots,
      decodedBody,
      onError: reportError,
    });
  };

  return {
    handle: (request, ctx) => handler.handle(request, ctx),
    localizeResponse,
    wrapFetch(fetch) {
      return async (request, ...args) => {
        const handled = await handler.handle(request, {
          waitUntil: findWaitUntil(args),
        });
        if (handled) return handled;
        return localizeResponse(request, await fetch(request, ...args));
      };
    },
  };
}
