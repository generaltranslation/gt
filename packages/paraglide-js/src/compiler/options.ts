import type { SourceLanguage } from './languages/language.js';
import type { ParaglideTarget } from './paraglide/targets.js';
import type { AutoImportOptions } from './project/auto-imports.js';

/** Options of `collectContext` and the CLI. */
export type ParaglideContextOptions = {
  /**
   * Paths or globs analyzed for usages, relative to the project root (the
   * nearest `package.json` at or above `root`). Defaults to the whole project.
   */
  include?: string[];
  /**
   * Paths or globs to skip. Passing `exclude` replaces the default list.
   * @defaultValue DEFAULT_EXCLUDE
   */
  exclude?: string[];
  /**
   * Controls which resolved files count as Paraglide JS message modules.
   * @defaultValue defaultTargets
   */
  targets?: readonly ParaglideTarget[];
  /**
   * Component file format adapters analyzed alongside JavaScript, TypeScript, and JSX.
   * @defaultValue defaultLanguages
   */
  languages?: readonly SourceLanguage[];
  /**
   * inlang project directories, relative to the project root, whose base-locale
   * message files receive metadata files. Detected automatically when omitted.
   */
  inlangProjects?: string[];
  /**
   * Number of source lines captured above and below each usage.
   * @defaultValue 10
   */
  radius?: number;
  /**
   * Paraglide JS output directories to trust without verification, relative to
   * the project root. Detected automatically when omitted.
   */
  outdirs?: string[];
  /**
   * Identifiers used without an explicit import (for example, `{ m: './src/paraglide/messages.js' }`).
   * Generated auto-imports are detected automatically; pass `false` to disable detection.
   */
  autoImports?: false | AutoImportOptions;
  /**
   * Persist per-file analysis results across runs in `gt-lock.json` or
   * `node_modules/.cache/paraglide-usage-context.json`.
   * @defaultValue false
   */
  cache?: boolean;
};
