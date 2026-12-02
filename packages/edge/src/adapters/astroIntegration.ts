import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_HEADERS_PREFIX } from '../core/constants.js';
import { stripSlashes } from '../core/slashes.js';
import { manifestPathFor } from '../manifest/manifest.js';
import { materializeStatic, verifyBuildOutput } from '../static/static.js';
import {
  createAstroMiddleware,
  type AstroMiddleware,
  type AstroMiddlewareOptions,
} from './astro.js';
import { moveHeadersDirectory } from './headersDirectory.js';
import { createFsAssetStore } from './node.js';
import { localizeStaticPages } from './staticPages.js';

const DEFAULT_CLIENT_ROOT = 'dist/client';
const DEFAULT_SERVER_HEADERS_ROOT = 'dist/server/gt';
const SERVER_HEADERS_DIRECTORY = 'gt';

export type AstroNodeMiddlewareOptions = Omit<
  AstroMiddlewareOptions,
  'store' | 'headersStore'
> & {
  /** The client build directory. Defaults to `dist/client`. */
  root?: string;
  /**
   * The directory that holds `headersPrefix`'s contents, outside `root`.
   * Defaults to `dist/server/gt`, where `gtEdgeAstro({ mode: 'ssr' })` moves
   * them; set it to `false` to read them from `root`.
   */
  headersRoot?: string | false;
};

export type GTEdgeAstroOptions = {
  /**
   * `'static'` (the default, for `output: 'static'`) points each locale's
   * prerendered pages at its chunks, writes the chunks into the build and
   * deletes `headersPrefix`; `'ssr'` moves `headersPrefix` out of the client
   * directory for `createAstroNodeMiddleware()`.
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
  base?: string;
  build?: { server?: URL; client?: URL };
};

export type AstroLoggerLike = {
  info(message: string): void;
  warn?(message: string): void;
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

/** `createAstroMiddleware()` over the build on disk, with the headers outside the client directory. */
export function createAstroNodeMiddleware(
  options: AstroNodeMiddlewareOptions = {}
): AstroMiddleware {
  const { root = DEFAULT_CLIENT_ROOT, headersRoot, ...middleware } = options;
  const resolvedHeadersRoot = headersRoot ?? DEFAULT_SERVER_HEADERS_ROOT;
  return createAstroMiddleware({
    ...middleware,
    store: createFsAssetStore({ root }),
    headersStore:
      resolvedHeadersRoot === false
        ? undefined
        : createFsAssetStore({ root: resolvedHeadersRoot }),
  });
}

async function exists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

/**
 * The Astro integration: after the build, checks the spliced chunks against
 * their manifest, then writes each locale's pages and chunks
 * (`mode: 'static'`) or moves `headersPrefix` out of the client directory
 * (`mode: 'ssr'`).
 */
export function gtEdgeAstro(
  options: GTEdgeAstroOptions = {}
): AstroIntegrationLike {
  const mode = options.mode ?? 'static';
  const headersPrefix = options.headersPrefix ?? DEFAULT_HEADERS_PREFIX;
  const manifestPath = manifestPathFor(headersPrefix);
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
          const pages = await localizeStaticPages({
            distDir,
            manifestPath,
            base: config?.base,
          });
          if (pages.skippedLocales.length > 0) {
            logger?.warn?.(
              `gt-edge: left the ${pages.skippedLocales.join(', ')} pages on the default-locale chunks, because their chunks do not share one hash. Build with delivery { hashStrategy: 'locale' }.`
            );
          }
          const result = await materializeStatic({
            distDir,
            manifestPath,
            maxHeaderBytes: options.maxHeaderBytes,
            overwriteDocuments: false,
          });
          logger?.info(
            `gt-edge: localized ${pages.pages.length} pages, wrote ${result.chunks.length} localized chunks and deleted ${headersPrefix}.`
          );
          return;
        }
        const root = config ? fileURLToPath(config.root) : process.cwd();
        const serverDir = config?.build?.server
          ? fileURLToPath(config.build.server)
          : undefined;
        const target =
          options.headersRoot !== undefined
            ? path.resolve(root, options.headersRoot)
            : serverDir !== undefined
              ? path.join(serverDir, SERVER_HEADERS_DIRECTORY)
              : path.resolve(root, DEFAULT_SERVER_HEADERS_ROOT);
        await moveHeadersDirectory({
          source: path.join(distDir, stripSlashes(headersPrefix)),
          target,
          clientDir: distDir,
          projectRoot: root,
          serverDir,
          diagnosticSource: 'gt-edge (astro)',
        });
        logger?.info(`gt-edge: moved ${headersPrefix} to ${target}.`);
      },
    },
  };
}
