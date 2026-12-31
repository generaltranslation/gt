import path from 'node:path';
import type { CollectorLogger } from './collector/collector.js';
import { createCollector } from './collector/create.js';
import type { ParaglideContextOptions } from './options.js';
import {
  ProjectResolver,
  type ProjectResolverOptions,
} from './resolver/project-resolver.js';

export type CollectContextOptions = ParaglideContextOptions &
  ProjectResolverOptions & {
    /** Project directory (or a subdirectory inside it). Defaults to the working directory. */
    root?: string;
    /** Receives warnings and analysis summaries. Defaults to warnings on `console.warn` with info dropped. */
    logger?: CollectorLogger;
  };

const QUIET_CONSOLE: CollectorLogger = {
  warn: (message) => console.warn(message),
  info: () => {},
};

/**
 * Analyzes the project and writes its metadata files. `include` is what
 * is analyzed. Imports are followed as the project's bundler would follow
 * them, as far as its config tells: see `ProjectResolver`.
 *
 * @param options - File selection, Paraglide discovery, caching, resolution, and extension options.
 */
export async function collectContext(
  /** @defaultValue {} */
  options: CollectContextOptions = {}
): Promise<void> {
  const root = path.resolve(options.root ?? process.cwd());
  const logger = options.logger ?? QUIET_CONSOLE;
  const resolver = new ProjectResolver(options, { root, logger });
  const collector = createCollector(options, {
    root,
    logger,
    resolver: resolver.resolve,
  });

  await collector.scanAll();
  await collector.write();
  await resolver.warnUnresolved();
}
