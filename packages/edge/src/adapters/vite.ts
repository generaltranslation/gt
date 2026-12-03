import { existsSync, realpathSync } from 'node:fs';
import { mkdtemp, rename, rm } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_HEADERS_PREFIX } from '../core/constants.js';
import { isPrivateHeadersPath } from '../core/routing.js';
import { stripLeadingSlashes, stripSlashes } from '../core/slashes.js';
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

type ViteOutputLike = { dir?: string };

type ViteBuildOptionsLike = {
  outDir: string;
  rollupOptions?: { output?: ViteOutputLike | ViteOutputLike[] };
};

type ViteConfigLike = {
  root: string;
  base?: string;
  consumer?: 'client' | 'server';
  build: ViteBuildOptionsLike & { ssr?: unknown };
  environments?: Record<
    string,
    { consumer?: 'client' | 'server'; build?: Partial<ViteBuildOptionsLike> }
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
  isBuilt?: boolean;
  config: { root: string; build: ViteBuildOptionsLike };
};

/** The part of Vite's `ViteBuilder` the plugin reads and wraps. */
export type ViteBuilderLike = {
  environments: Record<string, ViteBuildEnvironmentLike>;
  build(environment: ViteBuildEnvironmentLike): Promise<unknown>;
};

type HeadersMove = {
  builder: ViteBuilderLike;
  clientBuilt(distDir: string, config: ViteConfigLike): void;
  beforeBuild(environment: ViteBuildEnvironmentLike): Promise<void>;
  settle(): Promise<void>;
};

// Without `builder.sharedPlugins`, Vite gives each environment its own plugin instance, so they share a move by its target
const headersMoves = new Map<string, HeadersMove>();
type ClientBuild = { distDir: string; config: ViteConfigLike };
// Client builds whose headers moved outside an app build's tracking, such as in an earlier `buildApp` hook, by target
const untrackedMoves = new Map<string, ClientBuild>();
const runningBuilds = new WeakMap<ViteBuilderLike, { count: number }>();

function isBuilding(builder: ViteBuilderLike): boolean {
  return (runningBuilds.get(builder)?.count ?? 0) > 0;
}

function trackBuilds(builder: ViteBuilderLike): void {
  if (runningBuilds.has(builder)) return;
  const running = { count: 0 };
  runningBuilds.set(builder, running);
  const build = builder.build.bind(builder);
  const moves = () =>
    [...headersMoves.values()].filter((move) => move.builder === builder);
  builder.build = async (environment) => {
    running.count += 1;
    try {
      for (const move of moves()) await move.beforeBuild(environment);
      return await build(environment);
    } finally {
      running.count -= 1;
      if (running.count === 0) {
        for (const move of moves()) await move.settle();
      }
    }
  };
}

function overlaps(a: string, b: string): boolean {
  const within = (parent: string, child: string) => {
    const relative = path.relative(parent, child);
    return !relative.startsWith('..') && !path.isAbsolute(relative);
  };
  return within(a, b) || within(b, a);
}

/** Every directory an environment's build writes, as Vite resolves them before emptying each. */
function environmentOutDirs(config: {
  root: string;
  build: ViteBuildOptionsLike;
}): string[] {
  const { outDir, rollupOptions } = config.build;
  const output = rollupOptions?.output;
  const outputs = Array.isArray(output)
    ? output
    : output === undefined
      ? []
      : [output];
  const dirs =
    outputs.length === 0
      ? [outDir]
      : outputs.map((entry) => entry.dir ?? outDir);
  return [...new Set(dirs.map((dir) => path.resolve(config.root, dir)))];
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

function environmentBuild(
  config: ViteConfigLike,
  name: string
): ViteBuildOptionsLike | undefined {
  const build = config.environments?.[name]?.build;
  if (build?.outDir === undefined && build?.rollupOptions === undefined) {
    return undefined;
  }
  return {
    outDir: build.outDir ?? config.build.outDir,
    rollupOptions: build.rollupOptions,
  };
}

function clientOutDir(config: ViteConfigLike): string {
  return environmentOutDirs({
    root: config.root,
    build: environmentBuild(config, 'client') ?? config.build,
  })[0];
}

function serverOutDir(config: ViteConfigLike): string | undefined {
  const build = environmentBuild(config, 'ssr');
  return build && environmentOutDirs({ root: config.root, build })[0];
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

type NodeModuleError = NodeJS.ErrnoException & {
  requireStack?: unknown;
};

function canonicalizePath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  const trailing: string[] = [];
  let current = resolved;
  while (!existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) return resolved;
    trailing.push(path.basename(current));
    current = parent;
  }
  try {
    return path.join(realpathSync(current), ...trailing.reverse());
  } catch {
    return resolved;
  }
}

function isRelativeModuleSpecifier(specifier: string): boolean {
  return (
    specifier === '.' ||
    specifier === '..' ||
    specifier.startsWith('./') ||
    specifier.startsWith('../') ||
    specifier.startsWith('.\\') ||
    specifier.startsWith('..\\')
  );
}

function requiringModulePath(error: NodeModuleError): string | undefined {
  if (
    Array.isArray(error.requireStack) &&
    typeof error.requireStack[0] === 'string' &&
    error.requireStack[0].length > 0
  ) {
    return error.requireStack[0];
  }
  const marker = '\nRequire stack:\n- ';
  const index = error.message.indexOf(marker);
  if (index === -1) return undefined;
  const start = index + marker.length;
  const end = error.message.indexOf('\n', start);
  const entry = (
    end === -1 ? error.message.slice(start) : error.message.slice(start, end)
  ).trim();
  return entry.length > 0 ? entry : undefined;
}

function resolveMissingModuleTarget(
  target: string,
  error: NodeModuleError
): string | undefined {
  if (target.startsWith('file://')) {
    try {
      return canonicalizePath(fileURLToPath(target));
    } catch {
      return undefined;
    }
  }
  if (path.isAbsolute(target)) {
    return canonicalizePath(target);
  }
  if (isRelativeModuleSpecifier(target)) {
    const caller = requiringModulePath(error);
    return caller !== undefined
      ? canonicalizePath(path.resolve(path.dirname(caller), target))
      : undefined;
  }
  return undefined;
}

function isMissingManifestModule(
  error: NodeModuleError,
  manifestFiles: ReadonlySet<string>
): boolean {
  const firstLine = error.message.split('\n', 1)[0];
  const start = firstLine.indexOf("'");
  if (start === -1) return false;
  const importedFrom = firstLine.lastIndexOf("' imported from ");
  const end = importedFrom > start ? importedFrom : firstLine.lastIndexOf("'");
  if (end <= start) return false;
  const target = firstLine.slice(start + 1, end);
  const missing = resolveMissingModuleTarget(target, error);
  if (missing === undefined) return false;
  if (error.code !== 'MODULE_NOT_FOUND') {
    return manifestFiles.has(missing);
  }
  const directoryOnly = target.endsWith('/') || target.endsWith('\\');
  if (
    !directoryOnly &&
    (manifestFiles.has(missing) || manifestFiles.has(`${missing}.json`))
  ) {
    return true;
  }
  return manifestFiles.has(path.join(missing, 'index.json'));
}

function isMissingManifestError(
  error: unknown,
  manifestFiles: ReadonlySet<string>,
  storeManifestMessages: ReadonlySet<string>
): boolean {
  if (!(error instanceof Error)) return false;
  if (storeManifestMessages.has(error.message)) return true;
  const moduleError = error as NodeModuleError;
  const code = moduleError.code;
  if (code === 'ENOENT') {
    const errorPath = moduleError.path;
    return (
      errorPath !== undefined && manifestFiles.has(canonicalizePath(errorPath))
    );
  }
  if (code === 'ERR_MODULE_NOT_FOUND' || code === 'MODULE_NOT_FOUND') {
    return isMissingManifestModule(moduleError, manifestFiles);
  }
  return false;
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

  const moveHeaders = async (
    source: string,
    distDir: string,
    config: ViteConfigLike
  ) => {
    await moveHeadersDirectory({
      source,
      target: moveTarget(config),
      clientDir: distDir,
      projectRoot: config.root,
      serverDir: serverOutDir(config),
      diagnosticSource: 'gt-edge (vite)',
    });
  };

  const moveClientHeaders = (distDir: string, config: ViteConfigLike) =>
    moveHeaders(
      path.join(distDir, stripSlashes(headersPrefix)),
      distDir,
      config
    );

  /** Moves the client build's headers once no build runs, keeping them aside while a later build empties a directory that holds them. */
  const createHeadersMove = (
    builder: ViteBuilderLike,
    target: string
  ): HeadersMove => {
    let pending: ClientBuild | undefined;
    const earlier = untrackedMoves.get(target);
    untrackedMoves.delete(target);
    let moved: ClientBuild | undefined =
      earlier !== undefined &&
      Object.values(builder.environments).some(
        (environment) => environment.isBuilt
      ) &&
      existsSync(target)
        ? earlier
        : undefined;
    let staged: Promise<string> | undefined;
    const stage = async (outDirs: string[]): Promise<string> => {
      const outermost = outDirs.reduce(
        (shortest, dir) => (dir.length < shortest.length ? dir : shortest),
        target
      );
      const stageDir = await mkdtemp(
        path.join(path.dirname(outermost), '.gt-edge-stage-')
      );
      try {
        await rename(target, path.join(stageDir, 'headers'));
      } catch (error) {
        await rm(stageDir, { recursive: true, force: true });
        throw error;
      }
      return stageDir;
    };
    return {
      builder,
      clientBuilt(distDir, config) {
        pending = { distDir, config };
      },
      async beforeBuild(environment) {
        if (staged === undefined) {
          if (!moved || !existsSync(target)) return;
          const outDirs = environmentOutDirs(environment.config).filter((dir) =>
            overlaps(dir, target)
          );
          if (outDirs.length === 0) return;
          staged = stage(outDirs);
        }
        await staged;
      },
      async settle() {
        const stageDir = await staged?.catch(() => undefined);
        staged = undefined;
        if (stageDir !== undefined) {
          if (moved) {
            await moveHeaders(
              path.join(stageDir, 'headers'),
              moved.distDir,
              moved.config
            );
          }
          await rm(stageDir, { recursive: true, force: true });
        }
        if (pending) {
          const client = pending;
          pending = undefined;
          await moveClientHeaders(client.distDir, client.config);
          moved = client;
        }
      },
    };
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
      const { manifest } = handlerOptions;
      let manifestHeadersPrefix: Promise<string> | undefined;
      // The supplied manifest names the headers directory when the options do not
      const previewHeadersPrefix = (): Promise<string> => {
        if (
          handlerOptions.headersPrefix !== undefined ||
          manifest === undefined
        ) {
          return Promise.resolve(headersPrefix);
        }
        if (manifestHeadersPrefix === undefined) {
          const attempt = Promise.resolve()
            .then(() =>
              typeof manifest === 'function' ? manifest() : manifest
            )
            .then((loaded) => loaded.headersPrefix);
          manifestHeadersPrefix = attempt;
          attempt.catch(() => {
            if (manifestHeadersPrefix === attempt) {
              manifestHeadersPrefix = undefined;
            }
          });
        }
        return manifestHeadersPrefix;
      };
      let clientHandler: NodeRequestListener | undefined;
      let splitHandler: NodeRequestListener | undefined;
      const readsClientBuild = (): NodeRequestListener => {
        clientHandler ??= createNodeHandler({ ...options, root: previewRoot });
        return clientHandler;
      };
      const readsSplitBuild = (
        headers: string,
        prefix: string
      ): NodeRequestListener => {
        splitHandler ??= createNodeHandler({
          ...options,
          store: createSplitAssetStore({
            chunks: createFsAssetStore({ root: previewRoot! }),
            headers: createFsAssetStore({ root: headers }),
            headersPrefix: prefix,
          }),
        });
        return splitHandler;
      };
      const handlerFor = (prefix: string): NodeRequestListener | undefined => {
        const headersInClient = existsSync(
          path.join(previewRoot!, stripSlashes(prefix))
        );
        const headersMoved =
          previewHeadersRoot !== undefined &&
          !headersInClient &&
          existsSync(previewHeadersRoot);
        const splices =
          (manifest !== undefined && (headersInClient || headersMoved)) ||
          existsSync(path.join(previewRoot!, manifestPath)) ||
          (headersMoved &&
            movedManifestPath !== undefined &&
            existsSync(path.join(previewHeadersRoot, movedManifestPath)));
        if (!splices) return undefined;
        return headersMoved
          ? readsSplitBuild(previewHeadersRoot, prefix)
          : readsClientBuild();
      };
      const hidesHeaders = (
        res: ServerResponse,
        target: string,
        prefix: string
      ): boolean => {
        if (
          !isPrivateHeadersPath(target, prefix) &&
          !isPrivateHeadersPath(decodePathname(target), prefix)
        ) {
          return false;
        }
        res.statusCode = 404;
        res.end('Not Found');
        return true;
      };
      const headersOnDisk = (prefix: string): boolean =>
        existsSync(path.join(previewRoot!, stripSlashes(prefix))) ||
        (previewHeadersRoot !== undefined && existsSync(previewHeadersRoot));
      const manifestFiles = new Set<string>([
        ...(previewRoot !== undefined
          ? [
              canonicalizePath(
                path.resolve(previewRoot, stripLeadingSlashes(manifestPath))
              ),
            ]
          : []),
        ...(movedManifestPath !== undefined && previewHeadersRoot !== undefined
          ? [
              canonicalizePath(
                path.resolve(
                  previewHeadersRoot,
                  stripLeadingSlashes(movedManifestPath)
                )
              ),
            ]
          : []),
      ]);
      const storeManifestMessages = new Set<string>([
        `The gt-edge manifest was not found at "${manifestPath}".`,
        ...(movedManifestPath !== undefined
          ? [`The gt-edge manifest was not found at "${movedManifestPath}".`]
          : []),
      ]);
      const respond = async (
        req: IncomingMessage,
        res: ServerResponse,
        target: string
      ): Promise<boolean> => {
        if (handlerOptions.store) return readsClientBuild()(req, res, target);
        // A static build wrote each locale's chunks and deleted the manifest, so Vite serves them from disk
        if (build === 'static') {
          let prefix = headersPrefix;
          try {
            prefix = await previewHeadersPrefix();
          } catch (error) {
            if (
              !isMissingManifestError(
                error,
                manifestFiles,
                storeManifestMessages
              )
            ) {
              throw error;
            }
          }
          return hidesHeaders(res, target, prefix);
        }
        let prefix: string;
        try {
          prefix = await previewHeadersPrefix();
        } catch (error) {
          // A manifest loader reading the build fails once a static build deleted the headers
          if (
            !isMissingManifestError(
              error,
              manifestFiles,
              storeManifestMessages
            ) ||
            headersOnDisk(headersPrefix)
          ) {
            throw error;
          }
          return hidesHeaders(res, target, headersPrefix);
        }
        const handle = handlerFor(prefix);
        if (handle) return handle(req, res, target);
        return hidesHeaders(res, target, prefix);
      };
      server.middlewares.use((req, res, next) => {
        respond(req, res, stripBase(req.url ?? '/', base)).then((handled) => {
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
        // A build that does not splice, or whose chunks the compiler already wrote, has no manifest
        const manifestDirs = environmentOutDirs(config).filter((dir) =>
          existsSync(path.join(dir, manifestPath))
        );
        if (manifestDirs.length === 0) return;
        if (
          headersRoot !== undefined &&
          build !== 'static' &&
          manifestDirs.length > 1
        ) {
          throw new Error(
            `gt-edge (vite): refused to move the headers to \`${moveTarget(config)}\`, because several client output directories hold a splice manifest: ${manifestDirs.map((dir) => `\`${dir}\``).join(', ')}. Give the client build one output directory, or leave \`headersRoot\` unset.`
          );
        }
        if (build !== false) {
          for (const distDir of manifestDirs) {
            await verifyBuildOutput({
              distDir,
              manifestPath,
              maxHeaderBytes,
              throwOnError: true,
            });
          }
        }
        if (build === 'static') {
          for (const distDir of manifestDirs) {
            await materializeStatic({ distDir, manifestPath, maxHeaderBytes });
          }
          return;
        }
        if (headersRoot === undefined) return;
        const [distDir] = manifestDirs;
        const move = headersMoves.get(moveTarget(config));
        // `vite.build()` builds one environment without running `buildApp`
        if (!move || !isBuilding(move.builder)) {
          await moveClientHeaders(distDir, config);
          untrackedMoves.set(moveTarget(config), { distDir, config });
          return;
        }
        // A later build may empty the target, so the move waits until no build runs
        move.clientBuilt(distDir, config);
      },
    },
    buildApp: {
      order: 'pre',
      handler(builder) {
        if (headersRoot === undefined || !resolved) return;
        const target = moveTarget(resolved);
        trackBuilds(builder);
        headersMoves.set(target, createHeadersMove(builder, target));
      },
    },
  };
}
