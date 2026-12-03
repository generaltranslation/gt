import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_HEADERS_PREFIX } from '../core/constants.js';
import type {
  AssetStore,
  CacheStore,
  GTSpliceManifest,
  LocaleResolver,
} from '../core/types.js';
import { createGTEdgeHandler } from '../handler/handler.js';
import { manifestFromStore } from '../manifest/manifest.js';
import {
  createNodeHandler,
  type NodeIncomingRequest,
  type NodeNextFunction,
  type NodeServerResponse,
} from './node.js';

export type VitePreviewMiddlewareOptions = {
  outDir: string;
  manifestPath?: string;
  resolveLocale?: LocaleResolver;
  cache?: CacheStore;
  maxHeaderBytes?: number;
};
export type GTEdgeVitePluginOptions = Omit<
  VitePreviewMiddlewareOptions,
  'outDir'
> & { outDir?: string };
export type ViteConnectMiddleware = (
  req: NodeIncomingRequest,
  res: NodeServerResponse,
  next: NodeNextFunction
) => void;
export type GTEdgeVitePlugin = {
  name: string;
  configResolved(config: { root?: string; build?: { outDir?: string } }): void;
  configurePreviewServer(server: {
    middlewares: { use(middleware: ViteConnectMiddleware): void };
  }): void;
};

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

const inside = (root: string, target: string) => {
  const rel = path.relative(root, target);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

const stripLeadingSlashes = (value: string) => {
  let start = 0;
  while (start < value.length && value.charCodeAt(start) === 47) start++;
  return start === 0 ? value : value.slice(start);
};

export function createFsAssetStore(rootDir: string): AssetStore {
  const root = path.resolve(rootDir);
  let realRoot: Promise<string> | undefined;
  return {
    async get(assetPath: string) {
      if (assetPath.includes('\0') || assetPath.includes('\\')) return null;
      const stripped = stripLeadingSlashes(assetPath);
      if (!stripped) return null;
      const candidate = path.resolve(root, stripped);
      if (!inside(root, candidate)) return null;
      try {
        realRoot ??= realpath(root).catch(() => root);
        const [rRoot, rTarget] = await Promise.all([
          realRoot,
          realpath(candidate),
        ]);
        if (!inside(rRoot, rTarget)) return null;
        const buf = await readFile(rTarget);
        return {
          body: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
          contentType: MIME[path.extname(rTarget).toLowerCase()],
        };
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code === 'ENOENT' || code === 'EISDIR' || code === 'ENOTDIR') {
          return null;
        }
        throw err;
      }
    },
  };
}

export function createVitePreviewMiddleware(
  options: VitePreviewMiddlewareOptions
): ViteConnectMiddleware {
  const store = createFsAssetStore(options.outDir);
  const manifestPath =
    options.manifestPath ?? `${DEFAULT_HEADERS_PREFIX}/manifest.json`;
  let cached: Promise<GTSpliceManifest> | undefined;
  const mw = createNodeHandler(
    createGTEdgeHandler({
      manifest: () =>
        (cached ??= manifestFromStore(store, manifestPath).catch((err) => {
          cached = undefined;
          throw err;
        })),
      store,
      cache: options.cache,
      resolveLocale: options.resolveLocale,
      maxHeaderBytes: options.maxHeaderBytes,
    })
  );
  return (req, res, next) => {
    void mw(req, res, next);
  };
}

export function gtEdgeVitePlugin(
  options: GTEdgeVitePluginOptions = {}
): GTEdgeVitePlugin {
  let outDir = options.outDir ?? 'dist';
  return {
    name: 'gt-edge',
    configResolved(config) {
      if (options.outDir === undefined) {
        outDir = path.resolve(
          config.root ?? process.cwd(),
          config.build?.outDir ?? 'dist'
        );
      }
    },
    configurePreviewServer(server) {
      server.middlewares.use(
        createVitePreviewMiddleware({ ...options, outDir })
      );
    },
  };
}
