import { cp, mkdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_HEADERS_PREFIX } from '../core/constants.js';
import type {
  AssetBody,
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
import { manifestFromStore } from '../manifest/manifest.js';
import { materializeStatic, verifyBuildOutput } from '../static/static.js';
import { createFsAssetStore } from './node.js';

const DEFAULT_CLIENT_ROOT = 'dist/client';
const DEFAULT_SERVER_HEADERS_ROOT = 'dist/server/gt';

export type AstroMiddlewareOptions = Omit<
  GTEdgeHandlerOptions,
  'store' | 'cache' | 'documents'
> &
  LocalizeHtmlOptions & {
    /** Reads chunks, headers and the manifest; replaces `root` and `headersRoot`. */
    store?: AssetStore;
    /** The client build directory. Defaults to `dist/client`. */
    root?: string;
    /**
     * The directory that holds `headersPrefix`'s contents, outside `root`,
     * because Astro's SSR adapters serve the client directory before
     * middleware runs. Defaults to `dist/server/gt`, where `gtEdgeAstro()`
     * moves them; set it to `false` to read them from `root`.
     */
    headersRoot?: string | false;
    /** Defaults to `/_gt-headers`. */
    headersPrefix?: string;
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

export type GTEdgeAstroOptions = {
  /**
   * `'static'` (the default, for `output: 'static'`) writes each locale's
   * chunks into the build and deletes `headersPrefix`; `'ssr'` moves
   * `headersPrefix` out of the client directory for `createAstroMiddleware()`.
   */
  mode?: 'static' | 'ssr';
  /**
   * With `mode: 'ssr'`, where `headersPrefix`'s contents are moved, relative
   * to the project root. Defaults to `gt` in Astro's server build directory.
   */
  headersRoot?: string;
  /** Defaults to `/_gt-headers`. */
  headersPrefix?: string;
  maxHeaderBytes?: number;
};

/** The parts of Astro's integration hooks `gtEdgeAstro()` reads. */
export type AstroConfigLike = {
  root: URL;
  build?: { server?: URL; client?: URL };
};

export type AstroLoggerLike = {
  info(message: string): void;
};

export type AstroIntegrationLike = {
  name: 'gt-edge';
  hooks: {
    'astro:config:done': (options: { config: AstroConfigLike }) => void;
    'astro:build:done': (options: {
      dir: URL;
      logger?: AstroLoggerLike;
    }) => Promise<void>;
  };
};

function stripSlashes(value: string): string {
  return value.replace(/^\/+|\/+$/g, '');
}

function isUnder(assetPath: string, prefix: string): boolean {
  return assetPath === prefix || assetPath.startsWith(`${prefix}/`);
}

/** Chunks from one store, and `headersPrefix` paths from another without the prefix. */
function createSplitStore(
  chunks: AssetStore,
  headers: AssetStore,
  headersPrefix: string
): AssetStore {
  const prefix = `/${stripSlashes(headersPrefix)}`;
  const inHeaders = (assetPath: string): string | null =>
    isUnder(assetPath, prefix) ? assetPath.slice(prefix.length) || '/' : null;
  const readText = async (assetPath: string): Promise<string | null> => {
    const headerPath = inHeaders(assetPath);
    if (headerPath !== null) {
      return headers.getText
        ? headers.getText(headerPath)
        : headers.getHeader(headerPath);
    }
    return chunks.getText ? chunks.getText(assetPath) : null;
  };
  const readAsset = async (
    assetPath: string,
    read: (store: AssetStore, target: string) => Promise<AssetBody | null>
  ): Promise<AssetBody | null> => {
    const headerPath = inHeaders(assetPath);
    return headerPath === null
      ? read(chunks, assetPath)
      : read(headers, headerPath);
  };
  const store: AssetStore = {
    getChunk: (assetPath) =>
      readAsset(assetPath, (target, at) => target.getChunk(at)),
    getDocument: (assetPath) =>
      readAsset(assetPath, (target, at) => target.getDocument(at)),
    getHeader: async (assetPath) => {
      const headerPath = inHeaders(assetPath);
      return headerPath === null
        ? chunks.getHeader(assetPath)
        : headers.getHeader(headerPath);
    },
    getText: readText,
  };
  if (chunks.getFallbackAsset) {
    const fallback = chunks.getFallbackAsset.bind(chunks);
    store.getFallbackAsset = (assetPath) => fallback(assetPath);
  }
  return store;
}

function resolveStore(options: AstroMiddlewareOptions): AssetStore {
  if (options.store) return options.store;
  const clientStore = createFsAssetStore({
    root: options.root ?? DEFAULT_CLIENT_ROOT,
  });
  const headersRoot =
    options.headersRoot === undefined
      ? DEFAULT_SERVER_HEADERS_ROOT
      : options.headersRoot;
  if (headersRoot === false) return clientStore;
  return createSplitStore(
    clientStore,
    createFsAssetStore({ root: headersRoot }),
    options.headersPrefix ?? DEFAULT_HEADERS_PREFIX
  );
}

/**
 * Astro middleware (`onRequest`) that serves localized chunks, never serves
 * `headersPrefix`, and points a page rendered under a locale prefix at its
 * locale's chunks.
 */
export function createAstroMiddleware(
  options: AstroMiddlewareOptions = {}
): AstroMiddleware {
  const {
    store: _store,
    root: _root,
    headersRoot: _headersRoot,
    headersPrefix: _headersPrefix,
    cache,
    base,
    localizeDocuments = true,
    manifest,
    manifestPath,
    ...handlerOptions
  } = options;
  const store = resolveStore(options);
  const manifestSource = manifest ?? manifestFromStore(store, manifestPath);
  const handler = createGTEdgeHandler({
    ...handlerOptions,
    manifest: manifestSource,
    store,
    cache,
    documents: false,
  });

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
    } catch {
      return response;
    }
    return localizeDocumentResponse(context.request, response, current, {
      resolveLocale: handlerOptions.resolveLocale,
      base,
    });
  };
}

async function exists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

async function moveDirectory(from: string, to: string): Promise<void> {
  await rm(to, { recursive: true, force: true });
  await mkdir(path.dirname(to), { recursive: true });
  try {
    await rename(from, to);
  } catch (error) {
    if ((error as { code?: string }).code !== 'EXDEV') throw error;
    await cp(from, to, { recursive: true });
    await rm(from, { recursive: true, force: true });
  }
}

/**
 * The Astro integration: after the build, checks the spliced chunks against
 * their manifest, then writes each locale's chunks (`mode: 'static'`) or
 * moves `headersPrefix` out of the client directory (`mode: 'ssr'`).
 */
export function gtEdgeAstro(
  options: GTEdgeAstroOptions = {}
): AstroIntegrationLike {
  const mode = options.mode ?? 'static';
  const headersPrefix = options.headersPrefix ?? DEFAULT_HEADERS_PREFIX;
  const manifestPath = `/${stripSlashes(headersPrefix)}/manifest.json`;
  let config: AstroConfigLike | undefined;

  return {
    name: 'gt-edge',
    hooks: {
      'astro:config:done': ({ config: resolved }) => {
        config = resolved;
      },
      'astro:build:done': async ({ dir, logger }) => {
        const distDir = fileURLToPath(dir);
        if (!(await exists(path.join(distDir, manifestPath)))) return;
        await verifyBuildOutput({
          distDir,
          manifestPath,
          maxHeaderBytes: options.maxHeaderBytes,
          throwOnError: true,
        });
        if (mode === 'static') {
          const result = await materializeStatic({
            distDir,
            manifestPath,
            maxHeaderBytes: options.maxHeaderBytes,
          });
          logger?.info(
            `gt-edge: wrote ${result.chunks.length} localized chunks and deleted ${headersPrefix}.`
          );
          return;
        }
        const root = config ? fileURLToPath(config.root) : process.cwd();
        const target =
          options.headersRoot !== undefined
            ? path.resolve(root, options.headersRoot)
            : config?.build?.server
              ? path.join(fileURLToPath(config.build.server), 'gt')
              : path.resolve(root, DEFAULT_SERVER_HEADERS_ROOT);
        const source = path.join(distDir, stripSlashes(headersPrefix));
        if (path.resolve(target).startsWith(path.resolve(distDir) + path.sep)) {
          throw new Error(
            `gt-edge (astro): headersRoot \`${target}\` is inside the client build directory \`${distDir}\`, which Astro serves before middleware runs. Choose a directory outside it.`
          );
        }
        await moveDirectory(source, target);
        logger?.info(`gt-edge: moved ${headersPrefix} to ${target}.`);
      },
    },
  };
}
