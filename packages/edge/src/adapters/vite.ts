import { existsSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { DEFAULT_HEADERS_PREFIX } from '../core/constants.js';
import { isPrivateHeadersPath } from '../core/routing.js';
import { stripSlashes } from '../core/slashes.js';
import { manifestPathFor } from '../manifest/manifest.js';
import { materializeStatic, verifyBuildOutput } from '../static/static.js';
import { moveHeadersDirectory } from './headersDirectory.js';
import { createNodeHandler, type NodeHandlerOptions } from './node.js';

export type GTEdgeViteOptions = Omit<NodeHandlerOptions, 'root'> & {
  /**
   * The directory `vite preview` splices from. Defaults to the client
   * environment's `build.outDir`.
   */
  root?: string;
  /**
   * After a client build: `'verify'` checks the spliced chunks against their
   * manifest, `'static'` also writes each locale's chunks and deletes
   * `headersPrefix`, and false (the default) leaves both to the GT compiler.
   */
  build?: 'verify' | 'static' | false;
  /**
   * Once every environment is built, moves `headersPrefix`'s contents out of
   * the client build into this directory, relative to the project root, such
   * as `dist/server/_gt-headers`: hosts serve the client build before the
   * server's `fetch` runs. Read it with `createTanStackStartProxy({ headersStore })`.
   */
  headersRoot?: string;
  maxHeaderBytes?: number;
};

type ViteConfigLike = {
  root: string;
  base?: string;
  consumer?: 'client' | 'server';
  builder?: unknown;
  build: { outDir: string; ssr?: unknown };
  environments?: Record<
    string,
    { consumer?: 'client' | 'server'; build?: { outDir?: string } }
  >;
};

type ConnectNext = (error?: unknown) => void;

/** The part of Vite's preview server the plugin uses. */
export type VitePreviewServerLike = {
  middlewares: {
    use(
      middleware: (
        req: IncomingMessage,
        res: ServerResponse,
        next: ConnectNext
      ) => void
    ): unknown;
  };
};

type ViteEnvironmentContext = {
  environment?: { config: ViteConfigLike };
};

export type GTEdgeVitePlugin = {
  name: 'gt-edge';
  configResolved(config: ViteConfigLike): void;
  configurePreviewServer(server: VitePreviewServerLike): void;
  closeBundle: {
    order: 'post';
    sequential: true;
    handler(this: ViteEnvironmentContext | undefined): Promise<void>;
  };
  buildApp: { order: 'post'; handler(): Promise<void> };
};

function clientOutDir(config: ViteConfigLike): string {
  const outDir = config.environments?.client?.build?.outDir;
  return path.resolve(config.root, outDir ?? config.build.outDir);
}

function serverOutDir(config: ViteConfigLike): string | undefined {
  const outDir = config.environments?.ssr?.build?.outDir;
  return outDir === undefined ? undefined : path.resolve(config.root, outDir);
}

/** The path Vite serves the build under: `/` for a relative or absolute-URL `base`. */
function previewBase(base: string | undefined): string {
  if (base === undefined || !base.startsWith('/')) return '/';
  const trimmed = stripSlashes(base);
  return trimmed === '' ? '/' : `/${trimmed}/`;
}

/** `rawTarget` without the Vite `base` it starts with, keeping its spelling. */
function stripBase(rawTarget: string, base: string): string {
  if (base === '/') return rawTarget;
  if (rawTarget === base.slice(0, -1)) return '/';
  return rawTarget.startsWith(base)
    ? rawTarget.slice(base.length - 1)
    : rawTarget;
}

function decodePathname(rawTarget: string): string {
  const pathEnd = rawTarget.search(/[?#]/);
  const pathname = pathEnd === -1 ? rawTarget : rawTarget.slice(0, pathEnd);
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

/**
 * A Vite plugin that splices in `vite preview`, so a build that splices
 * translations can be checked locally, and optionally checks or statically
 * writes each locale's chunks after a client build, or moves the headers
 * out of the client build.
 */
export function gtEdgeVite(options: GTEdgeViteOptions = {}): GTEdgeVitePlugin {
  const {
    root,
    build = false,
    headersRoot,
    maxHeaderBytes,
    ...handlerOptions
  } = options;
  const headersPrefix = handlerOptions.headersPrefix ?? DEFAULT_HEADERS_PREFIX;
  const manifestPath =
    handlerOptions.manifestPath ?? manifestPathFor(headersPrefix);
  let resolved: ViteConfigLike | undefined;
  // The client build whose headers buildApp moves, once every environment is built
  let pendingMove: string | undefined;

  const moveHeaders = async (distDir: string, config: ViteConfigLike) => {
    await moveHeadersDirectory({
      source: path.join(distDir, stripSlashes(headersPrefix)),
      target: path.resolve(config.root, headersRoot!),
      clientDir: distDir,
      projectRoot: config.root,
      serverDir: serverOutDir(config),
      diagnosticSource: 'gt-edge (vite)',
    });
  };

  return {
    name: 'gt-edge',
    configResolved(config) {
      resolved ??= config;
    },
    configurePreviewServer(server) {
      const previewRoot =
        root ?? (resolved ? clientOutDir(resolved) : undefined);
      if (previewRoot === undefined && !handlerOptions.store) {
        throw new Error(
          'gt-edge (vite): set `root` to the directory `vite preview` serves.'
        );
      }
      const base = previewBase(resolved?.base);
      const handle = createNodeHandler({
        ...handlerOptions,
        maxHeaderBytes,
        root: previewRoot,
      });
      // A static build wrote each locale's chunks and deleted the manifest, so Vite serves them from disk
      const servesFromDisk = () =>
        !handlerOptions.store &&
        (build === 'static' ||
          !existsSync(path.join(previewRoot!, manifestPath)));
      server.middlewares.use((req, res, next) => {
        const target = stripBase(req.url ?? '/', base);
        if (servesFromDisk()) {
          if (
            isPrivateHeadersPath(target, headersPrefix) ||
            isPrivateHeadersPath(decodePathname(target), headersPrefix)
          ) {
            res.statusCode = 404;
            res.end('Not Found');
            return;
          }
          next();
          return;
        }
        handle(req, res, target).then((handled) => {
          if (!handled) next();
        }, next);
      });
    },
    closeBundle: {
      order: 'post',
      sequential: true,
      async handler() {
        if (build === false && headersRoot === undefined) return;
        const config = this?.environment?.config ?? resolved;
        if (!config) return;
        const isServer =
          config.consumer === undefined
            ? Boolean(config.build.ssr)
            : config.consumer === 'server';
        if (isServer) return;
        const distDir = path.resolve(config.root, config.build.outDir);
        // A build that does not splice, or whose chunks the compiler already wrote, has no manifest
        if (!existsSync(path.join(distDir, manifestPath))) return;
        if (build !== false) {
          await verifyBuildOutput({
            distDir,
            manifestPath,
            maxHeaderBytes,
            throwOnError: true,
          });
        }
        if (build === 'static') {
          await materializeStatic({ distDir, manifestPath, maxHeaderBytes });
          return;
        }
        if (headersRoot === undefined) return;
        // A server build that runs later empties its outDir, so an app build moves the headers once it ends
        if (resolved?.builder !== undefined) pendingMove = distDir;
        else await moveHeaders(distDir, config);
      },
    },
    buildApp: {
      order: 'post',
      async handler() {
        const distDir = pendingMove;
        pendingMove = undefined;
        if (distDir === undefined || !resolved) return;
        await moveHeaders(distDir, resolved);
      },
    },
  };
}
