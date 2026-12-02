import { existsSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { DEFAULT_HEADERS_PREFIX } from '../core/constants.js';
import { isPrivateHeadersPath } from '../core/routing.js';
import { stripSlashes } from '../core/slashes.js';
import { manifestPathFor } from '../manifest/manifest.js';
import { materializeStatic, verifyBuildOutput } from '../static/static.js';
import { createSplitAssetStore } from '../stores/splitStore.js';
import { moveHeadersDirectory } from './headersDirectory.js';
import {
  createFsAssetStore,
  createNodeHandler,
  type NodeHandlerOptions,
  type NodeRequestListener,
} from './node.js';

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
   * server's `fetch` runs. Read it with `createTanStackStartProxy({ headersStore })`;
   * `vite preview` reads it too.
   */
  headersRoot?: string;
  maxHeaderBytes?: number;
};

type ViteConfigLike = {
  root: string;
  base?: string;
  consumer?: 'client' | 'server';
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
  environment?: { name?: string; config: ViteConfigLike };
};

/** The part of Vite's `BuildEnvironment` the plugin reads. */
export type ViteBuildEnvironmentLike = {
  name: string;
  config: { root: string; build: { outDir: string } };
};

/** The part of Vite's `ViteBuilder` the plugin reads and wraps. */
export type ViteBuilderLike = {
  environments: Record<string, ViteBuildEnvironmentLike>;
  build(environment: ViteBuildEnvironmentLike): Promise<unknown>;
};

type BuildProgress = { inFlight: Set<string>; completed: Set<string> };

type HeadersMove = {
  builder: ViteBuilderLike;
  progress: BuildProgress;
  finish(): Promise<void>;
  /** The client build whose headers wait to move. */
  distDir?: string;
  config?: ViteConfigLike;
};

// Without `builder.sharedPlugins`, Vite gives each environment its own plugin instance, so they share a move by its target
const headersMoves = new Map<string, HeadersMove>();
const buildProgress = new WeakMap<ViteBuilderLike, BuildProgress>();

function trackBuilds(builder: ViteBuilderLike): BuildProgress {
  const tracked = buildProgress.get(builder);
  if (tracked) return tracked;
  const progress: BuildProgress = { inFlight: new Set(), completed: new Set() };
  buildProgress.set(builder, progress);
  const build = builder.build.bind(builder);
  builder.build = async (environment) => {
    progress.inFlight.add(environment.name);
    let output: unknown;
    try {
      output = await build(environment);
    } finally {
      progress.inFlight.delete(environment.name);
    }
    progress.completed.add(environment.name);
    for (const move of headersMoves.values()) {
      if (move.builder === builder) await move.finish();
    }
    return output;
  };
  return progress;
}

function overlaps(a: string, b: string): boolean {
  const within = (parent: string, child: string) => {
    const relative = path.relative(parent, child);
    return !relative.startsWith('..') && !path.isAbsolute(relative);
  };
  return within(a, b) || within(b, a);
}

export type GTEdgeVitePlugin = {
  name: 'gt-edge';
  configResolved(config: ViteConfigLike): void;
  configurePreviewServer(server: VitePreviewServerLike): void;
  closeBundle: {
    order: 'post';
    sequential: true;
    handler(this: ViteEnvironmentContext | undefined): Promise<void>;
  };
  buildApp: {
    order: 'pre';
    handler(builder: ViteBuilderLike): void;
  };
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
  const headersPath = `/${stripSlashes(headersPrefix)}`;
  // Where the manifest is once the headers moved, when it is under headersPrefix
  const movedManifestPath =
    manifestPath === headersPath || manifestPath.startsWith(`${headersPath}/`)
      ? manifestPath.slice(headersPath.length)
      : undefined;
  let resolved: ViteConfigLike | undefined;

  const moveTarget = (config: ViteConfigLike) =>
    path.resolve(config.root, headersRoot!);

  const moveHeaders = async (distDir: string, config: ViteConfigLike) => {
    await moveHeadersDirectory({
      source: path.join(distDir, stripSlashes(headersPrefix)),
      target: moveTarget(config),
      clientDir: distDir,
      projectRoot: config.root,
      serverDir: serverOutDir(config),
      diagnosticSource: 'gt-edge (vite)',
    });
  };

  /** Moves the headers once no build runs and every environment whose outDir overlaps `target` is built. */
  const moveWhenSettled = async (target: string) => {
    const move = headersMoves.get(target);
    if (!move?.config || move.distDir === undefined) return;
    if (move.progress.inFlight.size > 0) return;
    const pending = Object.values(move.builder.environments).some(
      (environment) =>
        !move.progress.completed.has(environment.name) &&
        overlaps(
          path.resolve(
            environment.config.root,
            environment.config.build.outDir
          ),
          target
        )
    );
    if (pending) return;
    headersMoves.delete(target);
    await moveHeaders(move.distDir, move.config);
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
      const previewHeadersRoot =
        headersRoot !== undefined && resolved
          ? moveTarget(resolved)
          : undefined;
      const options = { ...handlerOptions, manifestPath, maxHeaderBytes };
      let clientHandler: NodeRequestListener | undefined;
      let splitHandler: NodeRequestListener | undefined;
      const readsClientBuild = (): NodeRequestListener => {
        clientHandler ??= createNodeHandler({ ...options, root: previewRoot });
        return clientHandler;
      };
      const readsSplitBuild = (headers: string): NodeRequestListener => {
        splitHandler ??= createNodeHandler({
          ...options,
          store: createSplitAssetStore({
            chunks: createFsAssetStore({ root: previewRoot! }),
            headers: createFsAssetStore({ root: headers }),
            headersPrefix,
          }),
        });
        return splitHandler;
      };
      // A static build wrote each locale's chunks and deleted the manifest, so Vite serves them from disk
      const handlerFor = (): NodeRequestListener | undefined => {
        if (handlerOptions.store) return readsClientBuild();
        if (build === 'static') return undefined;
        const headersInClient = existsSync(
          path.join(previewRoot!, stripSlashes(headersPrefix))
        );
        const headersMoved =
          previewHeadersRoot !== undefined &&
          !headersInClient &&
          existsSync(previewHeadersRoot);
        const splices =
          (handlerOptions.manifest !== undefined &&
            (headersInClient || headersMoved)) ||
          existsSync(path.join(previewRoot!, manifestPath)) ||
          (headersMoved &&
            movedManifestPath !== undefined &&
            existsSync(path.join(previewHeadersRoot, movedManifestPath)));
        if (!splices) return undefined;
        return headersMoved
          ? readsSplitBuild(previewHeadersRoot)
          : readsClientBuild();
      };
      server.middlewares.use((req, res, next) => {
        const target = stripBase(req.url ?? '/', base);
        const handle = handlerFor();
        if (!handle) {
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
        const distDir = path.resolve(config.root, config.build.outDir);
        // A build that does not splice, or whose chunks the compiler already wrote, has no manifest
        if (!isServer && existsSync(path.join(distDir, manifestPath))) {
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
          const move = headersMoves.get(moveTarget(config));
          // `vite.build()` builds one environment without running `buildApp`
          if (!move) {
            await moveHeaders(distDir, config);
            return;
          }
          // A server build empties its outDir, so the move waits for every build that writes over the target
          move.distDir = distDir;
          move.config = config;
        }
      },
    },
    buildApp: {
      order: 'pre',
      handler(builder) {
        if (headersRoot === undefined || !resolved) return;
        const target = moveTarget(resolved);
        headersMoves.set(target, {
          builder,
          progress: trackBuilds(builder),
          finish: () => moveWhenSettled(target),
        });
      },
    },
  };
}
