import { existsSync } from 'node:fs';
import path from 'node:path';
import { manifestPathFor } from '../manifest/manifest.js';
import { materializeStatic, verifyBuildOutput } from '../static/static.js';
import {
  createExpressMiddleware,
  type ExpressLikeRequest,
  type ExpressLikeResponse,
  type ExpressMiddlewareOptions,
  type ExpressNextFunction,
} from './express.js';
import { localizeStaticPages } from './staticPages.js';

const DEFAULT_PUBLIC_DIR = 'public';

export type GatsbyPluginOptions = Omit<ExpressMiddlewareOptions, 'root'> & {
  /**
   * `'static'` (the default) writes each locale's chunks into `public/` after
   * the build and deletes `headersPrefix`; `'runtime'` keeps them for a
   * server that splices, such as `createExpressMiddleware()`.
   */
  mode?: 'static' | 'runtime';
  /** The build directory, relative to the site. Defaults to `public`. */
  publicDir?: string;
  maxHeaderBytes?: number;
};

/** The parts of Gatsby's node API arguments the plugin reads. */
export type GatsbyNodeArgsLike = {
  store?: { getState(): { program?: { directory?: string } } };
  reporter?: { info(message: string): void; warn?(message: string): void };
};

export type GatsbyDevServerArgsLike = GatsbyNodeArgsLike & {
  app: {
    use(
      middleware: (
        req: ExpressLikeRequest,
        res: ExpressLikeResponse,
        next: ExpressNextFunction
      ) => void
    ): unknown;
  };
};

export type GatsbyPlugin = {
  onPostBuild(args?: GatsbyNodeArgsLike): Promise<void>;
  onCreateDevServer(args: GatsbyDevServerArgsLike): void;
};

/**
 * Gatsby `gatsby-node` hooks: `onPostBuild` checks the spliced chunks
 * against their manifest and, in static mode, points each locale's pages at
 * its chunks and writes them;
 * `onCreateDevServer` serves a build's localized chunks when `public/` has a
 * manifest.
 */
export function createGatsbyPlugin(
  options: GatsbyPluginOptions = {}
): GatsbyPlugin {
  const {
    mode = 'static',
    publicDir = DEFAULT_PUBLIC_DIR,
    maxHeaderBytes,
    ...middlewareOptions
  } = options;
  const manifestPath =
    middlewareOptions.manifestPath ??
    manifestPathFor(middlewareOptions.headersPrefix);
  const resolvePublicDir = (args: GatsbyNodeArgsLike | undefined): string =>
    path.resolve(
      args?.store?.getState().program?.directory ?? process.cwd(),
      publicDir
    );

  return {
    async onPostBuild(args) {
      const distDir = resolvePublicDir(args);
      if (!existsSync(path.join(distDir, manifestPath))) return;
      await verifyBuildOutput({
        distDir,
        manifestPath,
        maxHeaderBytes,
        throwOnError: true,
      });
      if (mode !== 'static') return;
      const pages = await localizeStaticPages({ distDir, manifestPath });
      if (pages.skippedLocales.length > 0) {
        args?.reporter?.warn?.(
          `gt-edge: left the ${pages.skippedLocales.join(', ')} pages on the default-locale chunks, because their chunks do not share one hash. Build with delivery { hashStrategy: 'locale' }.`
        );
      }
      const result = await materializeStatic({
        distDir,
        manifestPath,
        maxHeaderBytes,
        overwriteDocuments: false,
      });
      args?.reporter?.info(
        `gt-edge: localized ${pages.pages.length} pages, wrote ${result.chunks.length} localized chunks and deleted the headers directory.`
      );
    },
    onCreateDevServer(args) {
      const root = resolvePublicDir(args);
      if (!existsSync(path.join(root, manifestPath))) return;
      args.app.use(
        createExpressMiddleware({
          ...middlewareOptions,
          manifestPath,
          maxHeaderBytes,
          root,
        })
      );
    },
  };
}
