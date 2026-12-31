import type { MiddlewareConfig } from '../../middleware-dir/types';

export type HeadersAndCookies = {
  localeHeaderName?: string;
  localeCookieName?: string;
  enableI18nCookieName?: string;
  referrerLocaleCookieName?: string;
  localeRoutingEnabledCookieName?: string;
  resetLocaleCookieName?: string;
};

export type CompilerOptions = {
  /**
   * Which compiler plugin to use: babel, swc, or none
   * @default 'none'
   */
  type: 'babel' | 'swc' | 'none';
  /**
   * Log level for the compiler plugin.
   * @default 'warn'
   */
  logLevel?: 'silent' | 'error' | 'warn' | 'info' | 'debug';
  /**
   * Whether to compile the translations at build time.
   * @default true
   */
  compileTimeHash?: boolean;
  /**
   * Whether to disable build checks.
   * @default false
   */
  disableBuildChecks?: boolean;
  /**
   * Whether to automatically wrap translatable JSX.
   * @default false
   */
  enableAutoJsxInjection?: boolean;
};

export type RenderMethod = 'skeleton' | 'replace' | 'default';

export const REQUEST_FUNCTION_TO_CONFIG_KEY = {
  getLocale: 'getLocalePath',
  getRegion: 'getRegionPath',
} as const;

// Middleware options are defaults for createNextMiddleware(), passed via env.
export type BaseWithGTConfigProps = MiddlewareConfig & {
  // Additional top-level keys are forwarded as runtime translation metadata.
  [key: string]: unknown;
  // Request scoped filepath
  dictionary?: string;
  config?: string;
  loadTranslationsPath?: string;
  loadDictionaryPath?: string;
  // Cloud integration. Credentials are read from environment variables.
  runtimeUrl?: string | null;
  cacheUrl?: string | null;
  cacheExpiryTime?: number;
  // Locale info
  locales?: string[];
  defaultLocale?: string;
  /** Allow GT to read and write cookies. Defaults to true. */
  cookies?: boolean;
  ignoreBrowserLocales?: boolean;
  disableInvalidLocaleWarning?: boolean;
  /** Regular expression source that limits i18n middleware routing by pathname, written for paths without the locale prefix. `<Link>`, `useLocalizeHref()` and `getLocalizeHref()` leave non-matching paths unprefixed. */
  pathRegex?: string;
  // Rendering
  renderSettings?: {
    method: RenderMethod;
    timeout?: number;
  };
  // Batching config
  maxConcurrentRequests?: number;
  maxBatchSize?: number;
  batchInterval?: number; // ms
  // Translation assistance
  description?: string;
  // ESLint integration
  eslint?: boolean; // Enable/disable ESLint config generation (default: true)
  eslintSeverity?: 'error' | 'warn'; // Severity level for ESLint rules (default: 'warn')
  overwriteESLintConfig?: boolean; // Allow overwriting existing eslint.config.mjs (default: false)
  // Other
  experimentalCompilerOptions?: CompilerOptions;
  headersAndCookies?: HeadersAndCookies;
  _usingPlugin?: boolean;
  /**
   * Opt-in id-tagging (off by default): exposes each `<T>`'s translation hash as
   * a `data-_gt-hash` attribute for tooling (localized replay, in-context QA).
   * Must be the literal `true` to enable — see `isIdTaggingEnabled`. ⚠️ Enabling
   * injects a `display:contents` `<span>` around any `<T>` that renders bare text
   * or a fragment (elements are annotated in place, no wrapper).
   */
  _tagIds?: boolean;
  // Request function paths
  getLocalePath?: string;
  getRegionPath?: string;
};

export type withGTConfigProps = BaseWithGTConfigProps & {
  /** Use GT_API_KEY instead. */
  apiKey?: never;
  /** Use GT_API_KEY instead. */
  devApiKey?: never;
  /** Use GT_PROJECT_ID instead. */
  projectId?: never;
};
