import type { CustomMapping } from '@generaltranslation/format';
import type { InferInput, ObjectEntries, ObjectSchema } from 'valibot';
import type {
  GTConfigSchema,
  GTFilesConfigSchema,
  GTOutputFileConfigSchema,
  GTParsingFlagsSchema,
} from '../config/schema';

// The loose schemas accept unknown keys, but their types list only known keys:
// an index signature would make Omit and Pick drop every known key.
type KnownKeys<TSchema extends { entries: ObjectEntries }> = InferInput<
  ObjectSchema<TSchema['entries'], undefined>
>;

/**
 * Options shared by the CLI, compiler, and runtimes under
 * `files.gt.parsingFlags` in gt.config.json.
 */
export type GTParsingFlags = KnownKeys<typeof GTParsingFlagsSchema>;

/**
 * Options that framework integrations, such as gt-next and gt-tanstack-start,
 * pass through to the @generaltranslation/compiler plugin.
 */
export type GTCompilerOptions = {
  /**
   * Log level for the compiler plugin.
   * @default 'warn'
   */
  logLevel?: 'silent' | 'error' | 'warn' | 'info' | 'debug';
  /**
   * Whether to compute translation hashes at build time.
   * @default true
   */
  compileTimeHash?: boolean;
  /**
   * Whether to disable the build checks for dynamic content.
   * @default false
   */
  disableBuildChecks?: boolean;
  /**
   * Whether to wrap translatable JSX automatically, for example
   * `<div>Hello</div>` becomes `<div><T>Hello</T></div>`. Defaults to false,
   * or to gt.config.json's `files.gt.parsingFlags.enableAutoJsxInjection` in
   * integrations that pass the config to the compiler, such as
   * gt-tanstack-start.
   */
  enableAutoJsxInjection?: boolean;
};

/** `delivery: { mode: 'inline' }`: every locale's catalog loads at runtime, the default. */
export type GTInlineDeliveryOptions = { mode: 'inline' };

/** `delivery: { mode: 'split' }`: options for chunk/module-split translation files. */
export type GTSplitDeliveryOptions = {
  mode: 'split';
  by?: 'chunk' | 'module';
  minifyHashes?: boolean;
  naming?: 'token' | 'map';
  requestCost?: number;
  previous?: string;
};

/**
 * `delivery: 'splice'` or `{ mode: 'splice', ... }`, for production Vite SPA builds:
 * splices `<T>` and static `t` templates into zero-lookup chunk headers with live
 * locale switching, localized documents, per-locale header JSON files, and a `gt-edge` manifest.
 */
export type GTSpliceDeliveryOptions = {
  mode: 'splice';
  /** Where localized chunks are served from. Defaults to `/_gt`. */
  chunkPrefix?: string;
  /** Where headers, localized documents, and the manifest are written. Defaults to `/_gt/headers`. */
  headersPrefix?: string;
  /** The cookie that holds the locale. Defaults to gt-react's locale cookie. */
  cookieName?: string;
  /** The cookie that turns translation off when `false`. Defaults to gt-react's enable-i18n cookie. */
  enableI18nCookieName?: string;
  /** Optional CSP nonce attribute for injected importmap and bootstrap script tags. */
  cspNonce?: string;
};

/** How translations reach the page in a production build. */
export type GTDeliveryConfig =
  | 'splice'
  | GTInlineDeliveryOptions
  | GTSplitDeliveryOptions
  | GTSpliceDeliveryOptions;

/** Configuration for generated GT translation files. */
export type GTOutputFileConfig = InferInput<typeof GTOutputFileConfigSchema>;

/**
 * File configuration is primarily consumed by the CLI. Other packages only
 * inspect `files.gt`, but must still accept the complete gt.config.json shape.
 */
export type GTFilesConfig = InferInput<typeof GTFilesConfigSchema>;

/**
 * The configuration stored in gt.config.json. All settings are optional.
 * `dictionary` is left out: the file holds a path, but runtime params hold the
 * loaded dictionary, and a GTConfig must still pass to initializeGT().
 */
export type GTConfig = Omit<
  KnownKeys<typeof GTConfigSchema>,
  'dictionary' | 'customMapping'
> & {
  // The schema only checks JSON shapes; the type names the locale properties.
  customMapping?: CustomMapping;
};
