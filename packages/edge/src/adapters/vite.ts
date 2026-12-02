import { existsSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { DEFAULT_HEADERS_PREFIX } from '../core/constants.js';
import { materializeStatic, verifyBuildOutput } from '../static/static.js';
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
  maxHeaderBytes?: number;
};

type ViteConfigLike = {
  root: string;
  consumer?: 'client' | 'server';
  build: { outDir: string; ssr?: unknown };
  environments?: Record<string, { build?: { outDir?: string } }>;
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
};

function clientOutDir(config: ViteConfigLike): string {
  const outDir = config.environments?.client?.build?.outDir;
  return path.resolve(config.root, outDir ?? config.build.outDir);
}

/**
 * A Vite plugin that splices in `vite preview`, so a build that splices
 * translations can be checked locally, and optionally checks or statically
 * writes each locale's chunks after a client build.
 */
export function gtEdgeVite(options: GTEdgeViteOptions = {}): GTEdgeVitePlugin {
  const { root, build = false, maxHeaderBytes, ...handlerOptions } = options;
  const manifestPath =
    handlerOptions.manifestPath ?? `${DEFAULT_HEADERS_PREFIX}/manifest.json`;
  let resolved: ViteConfigLike | undefined;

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
      const handle = createNodeHandler({
        ...handlerOptions,
        maxHeaderBytes,
        root: previewRoot,
      });
      server.middlewares.use((req, res, next) => {
        handle(req, res).then((handled) => {
          if (!handled) next();
        }, next);
      });
    },
    closeBundle: {
      order: 'post',
      sequential: true,
      async handler() {
        if (build === false) return;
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
        await verifyBuildOutput({
          distDir,
          manifestPath,
          maxHeaderBytes,
          throwOnError: true,
        });
        if (build === 'static') {
          await materializeStatic({ distDir, manifestPath, maxHeaderBytes });
        }
      },
    },
  };
}
