import type { ImportAlias } from './alias.js';

export type ImportResolution = {
  /** Import alias entries extracted from the bundler config. */
  aliases: readonly ImportAlias[];
  /** Base directory for root-relative paths such as `/src/a.js` (Vite's root). */
  rootDirectory?: string;
};

export type ConfigFailure = {
  /** Human-readable reason the bundler config could not be read. */
  error: string;
};

export type ConfigContext = {
  /** Imports a package from the project; undefined if not installed. */
  load<T = unknown>(specifier: string): Promise<T | undefined>;
};

/** Reads a bundler's import aliases from its config, without running it. */
export type BundlerConfig = {
  name: string;
  /** Possible config file names. */
  files: readonly string[];
  /** `file` is absolute. A failure, returned or thrown, is reported and the config skipped. */
  read(
    file: string,
    context: ConfigContext
  ): Promise<ImportResolution | ConfigFailure>;
};

/** In the order bundlers look for them. */
const CONFIG_EXTENSIONS = ['js', 'mjs', 'ts', 'cjs', 'mts', 'cts'];

/** `configFileNames("vite.config")` → `["vite.config.js", "vite.config.mjs", …]` */
export function configFileNames(baseName: string): string[] {
  return CONFIG_EXTENSIONS.map((extension) => `${baseName}.${extension}`);
}
