import path from 'path';
import fs from 'fs';
import type { NextConfig } from 'next';
// oxlint-disable-next-line no-restricted-imports -- a config schema module, which only Node loads
import { type GenericSchema, type InferOutput, safeParse } from 'valibot';
import {
  describeConfigIssues,
  describeConfigParseError,
  gtConfigFilePaths,
} from 'generaltranslation/config-schema';
import {
  GTNextConfigSchema,
  WithGTConfigPropsSchema,
} from './config-dir/schema';
import { credentialEnvNames } from 'generaltranslation/internal';
import { defaultWithGTConfigProps } from './config-dir/props/defaultWithGTConfigProps';
import {
  type BaseWithGTConfigProps,
  type CompilerOptions,
  type withGTConfigProps,
} from './config-dir/props/withGTConfigProps';
import {
  APIKeyMissingWarn,
  conflictingConfigurationBuildError,
  createBadFilepathWarning,
  createGTCompilerUnresolvedWarning,
  createNextI18nConfigMismatchWarning,
  invalidCanonicalLocalesError,
  invalidLocalesError,
  createProjectIdMismatchError,
  projectIdMissingWarn,
  nextInternalUnavailableWarning,
  splitTranslationsCompilerWarning,
  standardizedCanonicalLocalesWarning,
  unresolvedLoadDictionaryBuildError,
  unresolvedLoadTranslationsBuildError,
  missingDefaultLocaleBuildError,
} from './errors/createErrors';
import { compilePathRegex } from './utils/pathRegex';
import { isValidLocale, standardizeLocale } from '@generaltranslation/format';
import {
  localeRefreshSupported,
  rootParamStability,
  swcPluginWasmFileName,
  turboConfigStable,
} from './plugin/getStableNextVersionInfo';
import { distDir, nodeRequire } from './plugin/nodeCompat';
import { fillSplitTranslations } from './plugin/fillSplitTranslations';
import type { PageSegments } from './plugin/layoutDynamic';
import { PAGE_ID_PREFIX } from './provider/splitTranslationsPlaceholders';
import { validateCompiler } from './config-dir/utils/validateCompiler';
import {
  REQUEST_FUNCTION_ALIASES,
  resolveRequestFunctionPaths,
} from './config-dir/utils/resolveRequestFunctionPaths';
import { resolveConfigFilepath } from './config-dir/utils/resolveConfigFilepath';
import { cacheComponentsChecks } from './plugin/checks/cacheComponentsChecks';
import {
  cacheComponentsDevHotReloadDisabledWarning,
  cacheComponentsMissingLoadTranslationsError,
} from './errors/cacheComponents';
import { getRuntimeCredentials } from './setup/runtimeCredentials';
import {
  defaultLocaleRoutingEnabledCookieName,
  defaultReferrerLocaleCookieName,
  nextLocaleCookieName,
} from './utils/cookies';
import { splitMiddlewareConfig } from './middleware-dir/defaultMiddlewareConfig';
import { createGtNextPluginDiagnostic } from './errors/diagnostics';

type RuntimeCredentialProps = {
  apiKey?: string;
  projectId?: string;
  // Not a credential anymore, but a gt.config.json can still contain one.
  devApiKey?: string;
};

type InternalGTConfigProps = BaseWithGTConfigProps &
  RuntimeCredentialProps & {
    loadDictionaryEnabled?: boolean;
    loadTranslationsType?: 'remote' | 'custom' | 'disabled';
    _dictionaryFileType?: string;
    _cacheComponentsEnabled?: boolean;
  };

// Next.js before 15.3 reads Turbopack options from experimental.turbo, which Next.js 16 removed from its types.
type SupportedNextConfig = NextConfig & {
  experimental?: NonNullable<NextConfig['experimental']> & {
    turbo?: NextConfig['turbopack'];
  };
};

type WithGTConfigValue<T> =
  T extends Promise<infer U>
    ? Promise<U & NextConfig>
    : T extends PromiseLike<infer U>
      ? PromiseLike<U & NextConfig>
      : T & NextConfig;

type WithGTConfigResult<TNextConfig extends object> = TNextConfig extends (
  ...args: infer A
) => infer R
  ? (...args: A) => WithGTConfigValue<R>
  : TNextConfig & NextConfig;

// next@15.2.3, which gt-next is typed against, has no compiler.runAfterProductionCompile.
type NextCompilerConfig = NonNullable<NextConfig['compiler']> & {
  runAfterProductionCompile?: (metadata: {
    projectDir: string;
    distDir: string;
  }) => unknown;
};

/**
 * Whether this build runs fillSplitTranslations, warning when the option is on
 * and cannot work.
 */
function splitsTranslations(
  option: BaseWithGTConfigProps['experimentalSplitTranslations'],
  compilerOptions: CompilerOptions
): boolean {
  if (!option) return false;
  // The Babel compiler leaves a <T> whose hash depends on a runtime value
  // unhashed, and that hash can equal one only server components render.
  if (compilerOptions.type !== 'swc' || !compilerOptions.compileTimeHash) {
    console.warn(splitTranslationsCompilerWarning);
    return false;
  }
  return true;
}

// Placement reads the entries of Turbopack's client reference manifests, which
// webpack's do not list, after a production compile.
function getPageSegmentsAppDir(nextConfig: NextConfig): string | undefined {
  if (!process.env.TURBOPACK || process.env.NODE_ENV === 'development') {
    return undefined;
  }
  // PlacedTranslations reads the locale above any <Suspense> of the page, which fails
  // the Cache Components prerender of a page that reads it only inside one.
  // Next.js promotes experimental.cacheComponents after this config runs.
  const { useCache, cacheComponents } = (nextConfig.experimental ?? {}) as {
    useCache?: boolean;
    cacheComponents?: boolean;
  };
  if (nextConfig.cacheComponents || cacheComponents || useCache) {
    return undefined;
  }
  // A static export renders every page without a request.
  if (nextConfig.output === 'export') return undefined;
  // Next.js reads src/app only when there is no app directory.
  return ['app', 'src/app'].find((appDir) =>
    fs.existsSync(path.join(process.cwd(), appDir))
  );
}

// Next.js can move its internals, and without them no page is wrapped.
function requireNextInternal<Internal>(id: string): Internal | undefined {
  try {
    return nodeRequire(id) as Internal;
  } catch {
    console.warn(nextInternalUnavailableWarning(id));
    return undefined;
  }
}

// The SWC plugin resolves the file names Turbopack gives it from this root,
// which withGTConfig() pins: the user's, else the one Next.js would find.
function getTurbopackRoot(nextConfig: NextConfig): string | undefined {
  // Next.js prefers a deployment's tracing root to the config's turbopack.root.
  if (process.env.NEXT_PRIVATE_OUTPUT_TRACE_ROOT) return undefined;
  const roots = new Set(
    [nextConfig.outputFileTracingRoot, nextConfig.turbopack?.root]
      .filter((root): root is string => !!root)
      .map((root) => path.resolve(root))
  );
  if (roots.size) return roots.size === 1 ? Array.from(roots)[0] : undefined;
  const { findRootDirAndLockFiles, findRootDir } =
    requireNextInternal<{
      findRootDirAndLockFiles?: (dir: string) => { rootDir?: string };
      findRootDir?: (dir: string) => string | undefined;
    }>('next/dist/lib/find-root') ?? {};
  return findRootDirAndLockFiles
    ? findRootDirAndLockFiles(process.cwd()).rootDir
    : findRootDir?.(process.cwd());
}

// The SWC plugin wraps only these files, the pages and the layouts below a
// root layout, whose GTProvider sends the root set: Turbopack names files from
// a root that Next.js or a deployment adapter can still change after this runs.
function findSegmentFiles({ appDir, pageExtensions }: PageSegments): string[] {
  const read = (directory: string, belowLayout: boolean): string[] => {
    const entries = fs.readdirSync(directory, { withFileTypes: true });
    const named = (name: string) =>
      entries
        .filter(
          (entry) =>
            !entry.isDirectory() &&
            pageExtensions.some(
              (extension) => entry.name === `${name}.${extension}`
            )
        )
        .map((entry) => path.posix.join(directory, entry.name));
    const layouts = named('layout');
    const pages = [
      ...named('page'),
      ...entries.flatMap((entry) =>
        entry.isDirectory() && !entry.name.startsWith('_')
          ? read(
              path.posix.join(directory, entry.name),
              belowLayout || layouts.length > 0
            )
          : []
      ),
    ];
    // A file named layout with no page below it is an ordinary module.
    return belowLayout && pages.length ? [...pages, ...layouts] : pages;
  };
  return read(appDir, false);
}

function isThenable(value: unknown): value is PromiseLike<NextConfig> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'then' in value &&
    typeof value.then === 'function'
  );
}

/** Validates the keys gt.config.json shares with withGTConfig() props. */
function parseGTConfig<TSchema extends GenericSchema>(
  schema: TSchema,
  config: unknown,
  configName: string
): InferOutput<TSchema> {
  const result = safeParse(schema, config);
  if (result.success) return result.output;
  throw new Error(
    createGtNextPluginDiagnostic({
      severity: 'Error',
      ...describeConfigIssues(result.issues, configName),
    })
  );
}

function getNextI18nConfigMismatches(
  gtConfig: Partial<InternalGTConfigProps>,
  nextI18n: NonNullable<NextConfig['i18n']>
): string[] {
  const mismatches: string[] = [];

  if (
    gtConfig.defaultLocale !== undefined &&
    gtConfig.defaultLocale !== nextI18n.defaultLocale
  ) {
    mismatches.push(
      `defaultLocale: GT has ${JSON.stringify(gtConfig.defaultLocale)}; Next.js has ${JSON.stringify(nextI18n.defaultLocale)}`
    );
  }

  if (gtConfig.locales !== undefined) {
    // GT always supports its default locale, so compare and report that set.
    const gtLocales = Array.from(
      new Set(
        gtConfig.defaultLocale === undefined
          ? gtConfig.locales
          : [gtConfig.defaultLocale, ...gtConfig.locales]
      )
    );
    if (!haveSameLocales(gtLocales, nextI18n.locales)) {
      mismatches.push(
        `locales: GT has ${JSON.stringify(gtLocales)}; Next.js has ${JSON.stringify(nextI18n.locales)}`
      );
    }
  }

  return mismatches;
}

function haveSameLocales(
  gtLocales: readonly string[],
  nextLocales: readonly string[]
): boolean {
  const gtLocaleSet = new Set(gtLocales);
  const nextLocaleSet = new Set(nextLocales);
  return (
    gtLocaleSet.size === nextLocaleSet.size &&
    Array.from(gtLocaleSet).every((locale) => nextLocaleSet.has(locale))
  );
}

/**
 * Initializes General Translation settings for a Next.js application.
 *
 * Use it in `next.config.js` to enable GT translation functionality as a plugin.
 *
 * @example
 * // In next.config.ts
 * import { withGTConfig } from 'gt-next/config';
 * import type { NextConfig } from 'next';
 *
 * const nextConfig = {
 *   reactStrictMode: true,
 * } satisfies NextConfig;
 *
 * export default withGTConfig(nextConfig, {
 *   locales: ['en', 'es', 'fr'],
 *   defaultLocale: 'en'
 * })
 *
 * @param {object} nextConfig - The Next.js configuration object to extend
 * @param {withGTConfigProps} props - General Translation configuration properties
 * @returns {NextConfig} - An updated Next.js config with GT settings applied
 *
 * @throws {Error} If the project ID is missing and default URLs are used, or if the API key is required and missing from the environment.
 */
export function withGTConfig<TNextConfig extends object = NextConfig>(
  nextConfig?: TNextConfig,
  props: withGTConfigProps = {}
): WithGTConfigResult<TNextConfig> {
  // Next also accepts the `(phase, context) => config` function form. When given
  // one, call it and wrap the resolved config so `withGTConfig` composes with
  // other Next config plugins that return a config function — matching
  // `@sentry/nextjs`'s `withSentryConfig`. Without this, a function config would
  // be spread as a plain object below, silently dropping the user's config.
  if (typeof nextConfig === 'function') {
    const configFn = nextConfig as (
      phase: string,
      context: { defaultConfig: NextConfig }
    ) => NextConfig | Promise<NextConfig>;
    return ((phase: string, context: { defaultConfig: NextConfig }) => {
      const resolved = configFn(phase, context);
      return isThenable(resolved)
        ? resolved.then((resolvedConfig) => withGTConfig(resolvedConfig, props))
        : withGTConfig(resolved, props);
    }) as unknown as WithGTConfigResult<TNextConfig>;
  }

  const internalNextConfig = (nextConfig ??
    {}) as unknown as SupportedNextConfig;

  // ---------- LOAD GT CONFIG FILE ---------- //

  let loadedConfig: Partial<InternalGTConfigProps> = {};
  const configPath =
    props.config ||
    gtConfigFilePaths
      .map((configFilePath) => `./${configFilePath}`)
      .find((configFilePath) => fs.existsSync(configFilePath));
  const configFileExists = !!configPath && fs.existsSync(configPath);
  if (configFileExists) {
    let fileContent: unknown;
    try {
      fileContent = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    } catch (error) {
      throw new Error(
        createGtNextPluginDiagnostic({
          severity: 'Error',
          ...describeConfigParseError(error, configPath),
        })
      );
    }
    // A withGTConfig() prop only, so the file's value neither applies nor conflicts.
    const { experimentalSplitTranslations: _, ...fileConfig } = parseGTConfig(
      GTNextConfigSchema,
      fileContent,
      configPath
    );
    loadedConfig = fileConfig;
  }
  // next.config.js is often plain JavaScript, so props are not type-checked.
  parseGTConfig(
    WithGTConfigPropsSchema,
    props,
    'The withGTConfig() configuration'
  );

  // This warning intentionally compares Next.js i18n against explicit values
  // from the GT config file. Inline props use the conflict and merge paths below.
  const nextI18nConfigMismatches = internalNextConfig.i18n
    ? getNextI18nConfigMismatches(loadedConfig, internalNextConfig.i18n)
    : [];
  if (nextI18nConfigMismatches.length > 0) {
    console.warn(createNextI18nConfigMismatchWarning(nextI18nConfigMismatches));
  }

  // ---------- LOAD ENVIRONMENT VARIABLES ---------- //

  // The runtime uses the configured project ID before GT_PROJECT_ID, so a
  // build that sees two different ones would not run as either says.
  const configuredProjectId = props.projectId || loadedConfig.projectId;
  const { projectId, apiKey } = getRuntimeCredentials({});
  if (configuredProjectId && projectId && configuredProjectId !== projectId) {
    throw new Error(
      createProjectIdMismatchError(configuredProjectId, projectId)
    );
  }

  // conditionally add environment variables to config
  const envConfig: Partial<InternalGTConfigProps> = {
    ...(projectId ? { projectId } : {}),
    ...(apiKey ? { apiKey } : {}),
  };

  // ---------- CHECK FOR CONFIG CONFLICTS ---------- //

  // Check for conflicts between config and params
  const propsRecord = props as Record<string, unknown>;
  const conflicts = Object.entries(loadedConfig)
    .filter(([key, value]) => {
      // Skip if key doesn't exist in props
      if (!(key in props)) return false;

      const propValue = propsRecord[key];

      // Handle null/undefined values
      if (value == null || propValue == null) {
        return value !== propValue;
      }

      // Handle primitive types (string, number, boolean)
      if (typeof value !== 'object') {
        return value !== propValue;
      }

      // Handle arrays (no need for deep equality check)
      if (Array.isArray(value)) {
        if (!Array.isArray(propValue)) return true;
        if (value.length !== propValue.length) return true;
        return value.some((v, i) => v !== propValue[i]);
      }

      // Handle objects
      if (typeof value === 'object' && typeof propValue === 'object') {
        const valueRecord = value as Record<string, unknown>;
        const propRecord = propValue as Record<string, unknown>;
        const valueKeys = Object.keys(valueRecord);
        const propKeys = Object.keys(propRecord);
        const keys = new Set([...valueKeys, ...propKeys]);

        // Objects must match exactly (no need to go deeper)
        if (valueKeys.length !== propKeys.length) return true;
        return !Array.from(keys).every((k) => valueRecord[k] === propRecord[k]);
      }

      return false;
    })
    .map(([key, value]) =>
      key === 'apiKey' || key === 'devApiKey'
        ? `- Key: ${key} Next Config does not match GT Config`
        : `- Key: ${key} Next Config: ${JSON.stringify(propsRecord[key])} does not match GT Config: ${JSON.stringify(value)}`
    );

  if (conflicts.length) {
    throw new Error(conflictingConfigurationBuildError(conflicts));
  }

  // ---------- MERGE CONFIGS ---------- //

  // Merge cookie and header names
  const nextLocaleDetectionEnabled =
    internalNextConfig.i18n !== null &&
    internalNextConfig.i18n !== undefined &&
    internalNextConfig.i18n.localeDetection !== false;
  const mergedHeadersAndCookies = {
    ...defaultWithGTConfigProps.headersAndCookies,
    ...props.headersAndCookies,
    // Next.js internationalized routing only reads its standard preference
    // cookie. Keep the user's i18n config untouched while aligning GT's
    // client-side locale persistence with the router.
    ...(nextLocaleDetectionEnabled && {
      localeCookieName: nextLocaleCookieName,
    }),
  };

  // Merge compiler options
  const mergedExperimentalCompilerOptions = {
    ...defaultWithGTConfigProps.experimentalCompilerOptions,
    ...props.experimentalCompilerOptions,
  };

  // precedence: input > env > config file > defaults
  const mergedConfig: InternalGTConfigProps = {
    ...defaultWithGTConfigProps,
    ...loadedConfig,
    ...envConfig,
    ...props,
    headersAndCookies: mergedHeadersAndCookies,
    experimentalCompilerOptions: mergedExperimentalCompilerOptions,
    _usingPlugin: true, // flag to indicate plugin usage
  };

  if (!mergedConfig.defaultLocale) {
    throw new Error(missingDefaultLocaleBuildError);
  }

  compilePathRegex(mergedConfig.pathRegex);

  // clear up any issues with the compiler options
  validateCompiler(mergedConfig);

  // ----------- RESOLVE ANY EXTERNAL FILES ----------- //

  // Resolve wasm filepath
  const turboPackEnabled = !!process.env.TURBOPACK;
  let resolvedWasmFilePath = '';
  if (mergedConfig.experimentalCompilerOptions?.type === 'swc') {
    try {
      if (turboPackEnabled) {
        const absolutePath = path.resolve(distDir, swcPluginWasmFileName);
        resolvedWasmFilePath =
          './' + path.relative(process.cwd(), absolutePath).replace(/\\/g, '/');
      } else {
        resolvedWasmFilePath = path.resolve(distDir, swcPluginWasmFileName);
      }
    } catch (error) {
      console.error(
        createGTCompilerUnresolvedWarning('swc'),
        'Error message:',
        error
      );
      resolvedWasmFilePath = '';
      mergedConfig.experimentalCompilerOptions.type = 'none';
    }
  }

  // Resolve dictionary filepath
  const resolvedDictionaryFilePath =
    typeof mergedConfig.dictionary === 'string'
      ? mergedConfig.dictionary
      : resolveConfigFilepath('dictionary', ['.ts', '.js', '.json']); // fallback to dictionary

  // Get the type of dictionary file
  const resolvedDictionaryFilePathType = resolvedDictionaryFilePath
    ? path.extname(resolvedDictionaryFilePath)
    : undefined;
  if (resolvedDictionaryFilePathType) {
    mergedConfig._dictionaryFileType = resolvedDictionaryFilePathType;
  }

  // Resolve custom dictionary loader path
  const customLoadDictionaryPath =
    typeof mergedConfig.loadDictionaryPath === 'string'
      ? mergedConfig.loadDictionaryPath
      : resolveConfigFilepath('loadDictionary');

  // Resolve custom translation loader path
  const customLoadTranslationsPath =
    typeof mergedConfig.loadTranslationsPath === 'string'
      ? mergedConfig.loadTranslationsPath
      : resolveConfigFilepath('loadTranslations');

  // Resolve request function paths
  const requestFunctionPaths = resolveRequestFunctionPaths(mergedConfig);

  // Warn if found in /app directory
  if (
    !resolvedDictionaryFilePath &&
    resolveConfigFilepath('dictionary', ['.ts', '.js', '.json'], undefined, [
      './app',
      './src/app',
    ])
  ) {
    console.warn(
      createBadFilepathWarning('dictionary', ['./app', './src/app'])
    );
  }

  if (
    !customLoadDictionaryPath &&
    resolveConfigFilepath(
      'loadDictionary',
      ['.ts', '.js', '.json'],
      undefined,
      ['./app', './src/app']
    )
  ) {
    console.warn(
      createBadFilepathWarning('loadDictionary', ['./app', './src/app'])
    );
  }

  if (
    !customLoadTranslationsPath &&
    resolveConfigFilepath(
      'loadTranslations',
      ['.ts', '.js', '.json'],
      undefined,
      ['./app', './src/app']
    )
  ) {
    console.warn(
      createBadFilepathWarning('loadTranslations', ['./app', './src/app'])
    );
  }

  // ----------- LOCALE STANDARDIZATION ----------- //

  // Check if using Services
  const gtRuntimeTranslationEnabled = !!(
    mergedConfig.runtimeUrl === defaultWithGTConfigProps.runtimeUrl &&
    (process.env.NODE_ENV === 'production' ||
      process.env.NODE_ENV === 'development') &&
    mergedConfig.apiKey
  );
  const gtRemoteCacheEnabled = !!(
    mergedConfig.cacheUrl === defaultWithGTConfigProps.cacheUrl &&
    mergedConfig.loadTranslationsType === 'remote'
  );
  const gtServicesEnabled = !!(
    (gtRuntimeTranslationEnabled || gtRemoteCacheEnabled) &&
    mergedConfig.projectId
  );

  // Standardize locales
  mergedConfig.locales = Array.from(
    new Set([mergedConfig.defaultLocale, ...(mergedConfig.locales ?? [])])
  );

  // Standardize canonical locales
  const updatedCanonicalLocales: string[] = [];
  if (mergedConfig.customMapping) {
    mergedConfig.customMapping = Object.fromEntries(
      Object.entries(mergedConfig.customMapping).map(([key, value]) => {
        if (typeof value !== 'object' || !('code' in value)) {
          return [key, value];
        }
        const updatedLocale = gtServicesEnabled
          ? standardizeLocale((value as { code: string }).code)
          : (value as { code: string }).code;
        if (updatedLocale !== (value as { code: string }).code) {
          updatedCanonicalLocales.push(`${key} -> ${updatedLocale}`);
        }
        return [
          key,
          {
            ...value,
            code: updatedLocale,
          },
        ];
      })
    );
  }

  // Run cache component checks
  cacheComponentsChecks({
    nextConfig: internalNextConfig,
    requestFunctionPaths,
    localTranslationsEnabled: !!customLoadTranslationsPath,
    localDictionaryEnabled: !!customLoadDictionaryPath,
  });

  // ---------- DERIVED CONFIG ATTRIBUTES ---------- //

  // Local dictionary flag
  if (customLoadDictionaryPath) {
    // Check: file exists if provided
    if (!fs.existsSync(path.resolve(customLoadDictionaryPath))) {
      throw new Error(
        unresolvedLoadDictionaryBuildError(customLoadDictionaryPath)
      );
    } else {
      mergedConfig.loadDictionaryEnabled = true;
    }
  } else {
    mergedConfig.loadDictionaryEnabled = false;
  }

  // Local translations flag
  if (customLoadTranslationsPath) {
    // Check: file exists if provided
    if (!fs.existsSync(path.resolve(customLoadTranslationsPath))) {
      throw new Error(
        unresolvedLoadTranslationsBuildError(customLoadTranslationsPath)
      );
    } else {
      mergedConfig.loadTranslationsType = 'custom';
    }
  } else {
    mergedConfig.loadTranslationsType = 'remote';
  }

  if (internalNextConfig.cacheComponents) {
    if (mergedConfig.loadTranslationsType !== 'custom') {
      throw new Error(cacheComponentsMissingLoadTranslationsError);
    }
    if (isDevHotReloadEnabled(mergedConfig)) {
      console.warn(cacheComponentsDevHotReloadDisabledWarning);
    }
    mergedConfig._cacheComponentsEnabled = true;
    mergedConfig._disableDevHotReload = true;
    mergedConfig.cacheExpiryTime = 0;
  }

  // ---------- ERROR CHECKS ---------- //

  // Check: invalid locale
  if (!mergedConfig.customMapping && gtServicesEnabled) {
    const invalidLocales: string[] = [];
    mergedConfig.locales.forEach((locale) => {
      if (!isValidLocale(locale)) {
        invalidLocales.push(locale);
      }
    });
    if (invalidLocales.length) {
      throw new Error(invalidLocalesError(invalidLocales));
    }
  }

  // Check: invalid canonical locale
  if (mergedConfig.customMapping && gtServicesEnabled) {
    const invalidCanonicalLocales: string[] = [];
    mergedConfig.locales.forEach((locale) => {
      if (!isValidLocale(locale, mergedConfig.customMapping)) {
        invalidCanonicalLocales.push(locale);
      }
    });
    if (invalidCanonicalLocales.length) {
      throw new Error(invalidCanonicalLocalesError(invalidCanonicalLocales));
    }
  }

  // Check: projectId is not required for remote infrastructure, but warn if missing for dev, nothing for prod
  if (
    (mergedConfig.cacheUrl || mergedConfig.runtimeUrl) &&
    !mergedConfig.projectId &&
    process.env.NODE_ENV === 'development' &&
    mergedConfig.loadTranslationsType === 'remote' &&
    !mergedConfig.loadDictionaryEnabled // skip warn if using local dictionary
  ) {
    console.warn(projectIdMissingWarn);
  }

  // Check: An API key is required for runtime translation
  if (
    mergedConfig.projectId && // must have projectId for this check to matter anyways
    mergedConfig.runtimeUrl &&
    !mergedConfig.apiKey &&
    process.env.NODE_ENV === 'development'
  ) {
    console.warn(APIKeyMissingWarn);
  }

  // Check: if using GT infrastructure, warn about unsupported locales
  if (gtServicesEnabled) {
    // Warn about standardized canonical locales
    if (updatedCanonicalLocales.length) {
      console.warn(
        standardizedCanonicalLocalesWarning(updatedCanonicalLocales)
      );
    }
  }

  // ---------- STORE CONFIGURATIONS ---------- //
  const {
    projectId: _projectId,
    apiKey: _apiKey,
    devApiKey: _devApiKey,
    experimentalSplitTranslations: _experimentalSplitTranslations,
    ...privateConfigParams
  } = mergedConfig;
  // Middleware options get their own env var instead of the i18n config params.
  const { middlewareConfig, otherConfig } =
    splitMiddlewareConfig(privateConfigParams);
  const I18NConfigParams = JSON.stringify(otherConfig);
  const clientI18NConfigParams = {
    // Not a secret: it is in every CDN URL. One that only the environment
    // sets is left out, so each deployment reads its own GT_PROJECT_ID.
    projectId: configuredProjectId,
    defaultLocale: mergedConfig.defaultLocale,
    locales: mergedConfig.locales,
    customMapping: mergedConfig.customMapping,
    timeZone: mergedConfig.timeZone,
    localeMatcher: mergedConfig.localeMatcher,
    runtimeUrl: mergedConfig.runtimeUrl,
    cacheUrl: mergedConfig.cacheUrl,
    cacheExpiryTime: mergedConfig.cacheExpiryTime,
    maxConcurrentRequests: mergedConfig.maxConcurrentRequests,
    maxBatchSize: mergedConfig.maxBatchSize,
    batchInterval: mergedConfig.batchInterval,
    renderSettings: {
      timeout: mergedConfig.renderSettings?.timeout,
    },
    headersAndCookies: {
      localeCookieName: mergedConfig.headersAndCookies?.localeCookieName,
    },
    _versionId: mergedConfig._versionId,
    _disableDevHotReload: mergedConfig._disableDevHotReload,
    _tagIds: mergedConfig._tagIds,
  };

  const { type: _type, ...compilerOptions } =
    mergedConfig.experimentalCompilerOptions || {};

  // The SWC plugin reads autoderive only from gt.config.json parsingFlags.

  const splitTranslations = splitsTranslations(
    props.experimentalSplitTranslations,
    mergedExperimentalCompilerOptions
  );
  // experimental.turbo is deprecated in next@15.3.0.
  // Check for experimental.turbo. If we write to turbopack field, experimental fields will be ignored.
  // Yet, if there are other resolveAlias fields, we don't want to be ignored either.
  const experimentalTurbopack = !(
    turboConfigStable &&
    (!internalNextConfig.experimental?.turbo ||
      internalNextConfig.turbopack?.resolveAlias)
  );

  const pageSegmentsAppDir =
    splitTranslations && !experimentalTurbopack
      ? getPageSegmentsAppDir(internalNextConfig)
      : undefined;
  const turbopackRoot = pageSegmentsAppDir
    ? getTurbopackRoot(internalNextConfig)
    : undefined;
  const pageExtensions = turbopackRoot
    ? (internalNextConfig.pageExtensions ??
      requireNextInternal<typeof import('next/dist/server/config-shared')>(
        'next/dist/server/config-shared'
      )?.defaultConfig.pageExtensions)
    : undefined;
  const pageSegments: PageSegments | undefined =
    pageSegmentsAppDir && pageExtensions
      ? { appDir: pageSegmentsAppDir, pageExtensions }
      : undefined;

  const swcPluginOptions: Record<string, unknown> = {
    ...compilerOptions,
    autoderiveJsx: loadedConfig.files?.gt?.parsingFlags?.autoderive ?? false,
    ...(splitTranslations && { splitTranslations }),
    ...(pageSegments && {
      pageSegments: {
        ...pageSegments,
        root: turbopackRoot,
        pages: findSegmentFiles(pageSegments),
        idPrefix: PAGE_ID_PREFIX,
      },
    }),
  };

  const swcPluginEntry: [string, Record<string, unknown>] | null =
    mergedConfig.experimentalCompilerOptions?.type === 'swc'
      ? [resolvedWasmFilePath, swcPluginOptions]
      : null;

  const turboAliases = {
    'gt-next/internal/_dictionary': resolvedDictionaryFilePath || '',
    'gt-next/internal/_load-translations': customLoadTranslationsPath || '',
    'gt-next/internal/_load-dictionary': customLoadDictionaryPath || '',
    ...Object.fromEntries(
      Object.entries(requestFunctionPaths).map(([functionName, path]) => {
        return [
          REQUEST_FUNCTION_ALIASES[
            functionName as keyof typeof REQUEST_FUNCTION_ALIASES
          ],
          path,
        ];
      })
    ),
  };

  const userCompiler: NextCompilerConfig = internalNextConfig.compiler ?? {};
  const splitTranslationsCompiler: NextCompilerConfig = {
    ...userCompiler,
    runAfterProductionCompile: async (metadata) => {
      fillSplitTranslations(
        metadata.distDir,
        pageSegments && {
          ...pageSegments,
          appDir: path.resolve(metadata.projectDir, pageSegments.appDir),
        }
      );
      await userCompiler.runAfterProductionCompile?.(metadata);
    },
  };

  const config: NextConfig = {
    ...internalNextConfig,
    ...(splitTranslations && { compiler: splitTranslationsCompiler }),
    ...(pageSegments && { outputFileTracingRoot: turbopackRoot }),
    transpilePackages: Array.from(
      new Set([...(internalNextConfig.transpilePackages || []), 'gt-next'])
    ),
    env: {
      ...internalNextConfig.env,
      _GENERALTRANSLATION_LOCALE_REFRESH_SUPPORTED:
        localeRefreshSupported.toString(),
      _GENERALTRANSLATION_I18N_CONFIG_PARAMS: I18NConfigParams,
      _GENERALTRANSLATION_MIDDLEWARE_CONFIG: JSON.stringify(middlewareConfig),
      NEXT_PUBLIC_GENERALTRANSLATION_I18N_CONFIG_PARAMS: JSON.stringify(
        clientI18NConfigParams
      ),
      ...(resolvedDictionaryFilePathType && {
        _GENERALTRANSLATION_DICTIONARY_FILE_TYPE:
          resolvedDictionaryFilePathType,
      }),
      _GENERALTRANSLATION_LOCAL_DICTIONARY_ENABLED:
        mergedConfig.loadDictionaryEnabled.toString(),
      _GENERALTRANSLATION_LOCAL_TRANSLATION_ENABLED: (
        mergedConfig.loadTranslationsType === 'custom'
      ).toString(),
      _GENERALTRANSLATION_DEFAULT_LOCALE: mergedConfig.defaultLocale,
      _GENERALTRANSLATION_GT_SERVICES_ENABLED: gtServicesEnabled.toString(),
      _GENERALTRANSLATION_IGNORE_BROWSER_LOCALES:
        mergedConfig.ignoreBrowserLocales?.toString() ||
        defaultWithGTConfigProps.ignoreBrowserLocales.toString() ||
        'false',
      _GENERALTRANSLATION_CUSTOM_GET_LOCALE_ENABLED:
        requestFunctionPaths.getLocale ? 'true' : 'false',
      _GENERALTRANSLATION_DISABLE_INVALID_LOCALE_WARNING:
        mergedConfig.disableInvalidLocaleWarning?.toString() || 'false',
      _GENERALTRANSLATION_SPLIT_TRANSLATIONS: splitTranslations.toString(),
      // Development only: exposes GT_PROJECT_ID and GT_API_KEY to client code
      // for hot reload. `next build` never sets these, so production bundles
      // get no key.
      ...(isDevHotReloadEnabled(mergedConfig) &&
        !mergedConfig._disableDevHotReload && {
          [credentialEnvNames.projectId]: mergedConfig.projectId,
          [credentialEnvNames.apiKey]: mergedConfig.apiKey,
        }),
      // nextConfig.env intentionally makes these available to client-boundary.tsx.
      ...(mergedConfig.pathRegex !== undefined && {
        _GENERALTRANSLATION_PATH_REGEX: mergedConfig.pathRegex,
      }),
      _GENERALTRANSLATION_LOCALE_ROUTING_ENABLED_COOKIE_NAME:
        mergedHeadersAndCookies.localeRoutingEnabledCookieName ||
        defaultLocaleRoutingEnabledCookieName,
      _GENERALTRANSLATION_REFERRER_LOCALE_COOKIE_NAME:
        mergedHeadersAndCookies.referrerLocaleCookieName ||
        defaultReferrerLocaleCookieName,
    },
    ...(turboPackEnabled &&
      !experimentalTurbopack && {
        turbopack: {
          ...internalNextConfig.turbopack,
          ...(pageSegments && { root: turbopackRoot }),
          resolveAlias: {
            ...internalNextConfig.turbopack?.resolveAlias,
            ...turboAliases,
          },
        },
      }),
    experimental: {
      ...internalNextConfig.experimental,
      ...(rootParamStability === 'experimental' && {
        rootParams: true,
      }),
      swcPlugins: [
        ...(internalNextConfig.experimental?.swcPlugins || []),
        ...(swcPluginEntry ? [swcPluginEntry] : []),
      ],
      ...(turboPackEnabled &&
        experimentalTurbopack && {
          turbo: {
            ...internalNextConfig.experimental?.turbo,
            resolveAlias: {
              ...internalNextConfig.experimental?.turbo?.resolveAlias,
              ...turboAliases,
            },
          },
        }),
    },
    webpack: function webpack(
      ...[webpackConfig, options]: Parameters<
        NonNullable<NextConfig['webpack']>
      >
    ) {
      // Only apply webpack aliases if we're using webpack (not Turbopack)
      if (!turboPackEnabled) {
        // Try to load GT compiler if available
        if (mergedConfig.experimentalCompilerOptions?.type === 'babel') {
          try {
            const { webpack: gtUnplugin } = nodeRequire(
              '@generaltranslation/compiler'
            );
            webpackConfig.plugins.unshift(
              gtUnplugin({
                ...mergedConfig.experimentalCompilerOptions,
                // Without a file, the compiler warns that there is no config.
                ...(configFileExists && { gtConfig: loadedConfig }),
                autoJsxImportSource: 'gt-next',
              })
            );
          } catch (e) {
            mergedConfig.experimentalCompilerOptions.type = 'none';
            console.warn(
              createGTCompilerUnresolvedWarning('babel'),
              'Error message:',
              e
            );
          }
        }

        // Disable cache in dev bc people might move around loadTranslations() and loadDictionary() files
        if (process.env.NODE_ENV === 'development') {
          webpackConfig.cache = false;
        }
        if (resolvedDictionaryFilePath) {
          webpackConfig.resolve.alias['gt-next/internal/_dictionary'] =
            path.resolve(webpackConfig.context, resolvedDictionaryFilePath);
        }
        if (customLoadTranslationsPath) {
          webpackConfig.resolve.alias[`gt-next/internal/_load-translations`] =
            path.resolve(webpackConfig.context, customLoadTranslationsPath);
        }
        if (customLoadDictionaryPath) {
          webpackConfig.resolve.alias[`gt-next/internal/_load-dictionary`] =
            path.resolve(webpackConfig.context, customLoadDictionaryPath);
        }
        for (const [functionName, pathString] of Object.entries(
          requestFunctionPaths
        )) {
          const key =
            REQUEST_FUNCTION_ALIASES[
              functionName as keyof typeof REQUEST_FUNCTION_ALIASES
            ];
          webpackConfig.resolve.alias[key] = path.resolve(
            webpackConfig.context,
            pathString
          );
        }
        // Webpack parses .mjs as strict ESM and does not treat require()
        // calls as dependencies, so the require()-backed internal aliases
        // above would never apply and their runtime errors are swallowed
        // (loaders silently no-op). Parse gt-next's ESM dist as
        // javascript/auto so webpack picks up those require() calls.
        // Server compilation only: the call sites are server-only, and this
        // keeps the rule from ever pulling a user's loader file into the
        // client bundle. Turbopack resolves them through resolveAlias and
        // needs no rule.
        // The guard mirrors the alias block above: any configured alias
        // enables the rule. The request-function aliases are static-imported
        // (initGT.server), and resolve.alias applies at resolution regardless
        // of parser mode, so they work without the rule; they gate it anyway
        // for symmetry and for any future require()-backed consumer.
        if (
          options.isServer &&
          (resolvedDictionaryFilePath ||
            customLoadTranslationsPath ||
            customLoadDictionaryPath ||
            Object.keys(requestFunctionPaths).length > 0)
        ) {
          // gt-next normally resolves inside a node_modules dir (app-local,
          // hoisted monorepo root, or the pnpm store), but symlinked installs
          // (workspace:*, file:) resolve to a real path with no node_modules
          // segment — so also match this package's dist dir, where this
          // compiled file lives.
          const gtNextDistDirs: (string | RegExp)[] = [
            /node_modules[\\/]gt-next[\\/]dist[\\/]/,
          ];
          try {
            // Trust __dirname only when it verifiably is gt-next's dist: a
            // bundler that inlines this file elsewhere would otherwise widen
            // the rule to every .mjs under its output dir. The compiled
            // config always sits beside its ESM twin and the internal
            // modules these aliases target. The sentinel is the native
            // translation loader stub, which every gt-next build ships.
            if (
              fs.existsSync(path.join(__dirname, 'config.mjs')) &&
              fs.existsSync(
                path.join(__dirname, 'internal', '_load-translations.mjs')
              )
            ) {
              gtNextDistDirs.push(__dirname + path.sep);
            }
          } catch {
            // __dirname is undefined when the ESM dist of this module is
            // loaded natively; the node_modules pattern still applies.
          }
          webpackConfig.module ??= {};
          webpackConfig.module.rules ??= [];
          webpackConfig.module.rules.push({
            test: /\.mjs$/,
            include: gtNextDistDirs,
            type: 'javascript/auto',
          });
        }
      }
      if (typeof internalNextConfig.webpack === 'function') {
        return internalNextConfig.webpack(webpackConfig, options);
      }
      return webpackConfig;
    },
  };
  return config as WithGTConfigResult<TNextConfig>;
}

function isDevHotReloadEnabled(config: InternalGTConfigProps): boolean {
  return (
    !!config.apiKey &&
    !!config.projectId &&
    config.runtimeUrl !== null &&
    config.runtimeUrl !== '' &&
    process.env.NODE_ENV === 'development'
  );
}
