import {
  createUnplugin,
  type UnpluginBuildContext,
  type UnpluginOptions,
} from 'unplugin';
import fs from 'node:fs';
import path from 'node:path';
import * as parser from '@babel/parser';
import generate from '@babel/generator';
import traverse from '@babel/traverse';
import {
  describeConfigParseError,
  gtConfigFilePaths,
  validateGTConfig,
} from 'generaltranslation/config-schema';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { GT_MESSAGE_IMPORT_SOURCES } from 'generaltranslation/internal';

// Core modules
import {
  GTConfig,
  PluginConfig,
  type SplitTranslationsOptions,
} from './config/pluginConfig';

// Import passes
import { collectionPass } from './passes/collectionPass';
import { injectionPass } from './passes/injectionPass';
import { handleErrors, InvalidLibraryUsageError } from './passes/handleErrors';
import { initializeState } from './state/utils/initializeState';
import {
  describeChunks,
  getChunkImportMapOptions,
  type ChunkImportMap,
} from './transform/chunk-translations/chunkImportMap';
import {
  CHUNK_TRANSLATIONS_SOURCE,
  UNSPLIT_LOADER_PLACEHOLDER,
  getChunkTranslations,
  getMinifyHashes,
  getChunkTranslationsNaming,
  getChunkTranslationsSplit,
  getRegionSplit,
  resolveChunkTranslations,
} from './transform/chunk-translations/resolveChunkTranslations';
import {
  canImportChunkTranslations,
  finishChunkTranslationsFile,
  recordRuntimeReader,
  wrapDynamicImports,
} from './transform/chunk-translations/chunkTranslationsModule';
import {
  UNSTARTED_APP_WARNING,
  createBundledCatalogsWarning,
  createMissingTranslationsWarning,
  createUngatedImportsWarning,
  createUnreadImportsError,
  loadChunkTranslationsTable,
  writeChunkTranslations,
} from './transform/chunk-translations/writeChunkTranslations';
import {
  findImportedChunks,
  findUngatedImports,
  passPreloads,
  replaceImportedChunks,
  type UngatedImports,
} from './transform/chunk-translations/assignTranslations';
import {
  createConservativeSplitMessage,
  createMissingPreviousWarning,
  writeRegionTranslations,
} from './transform/chunk-translations/writeRegionTranslations';
import {
  initialisesModulesLazily,
  type RegionModuleInfo,
} from './transform/chunk-translations/createRegionGraph';
import {
  createRuntimeHashesWarning,
  minifyChunk,
} from './transform/chunk-translations/hashMinification';
import {
  createUnsplitTranslationsMessage,
  getUnsplitTranslations,
  replaceUnsplitLoader,
} from './transform/chunk-translations/unsplitTranslations';
import { getPageBase } from './transform/chunk-translations/startupScript';
import {
  generateReplacementsMap,
  moveChunkMap,
  trackReplacements,
  type BundledChunk,
} from './transform/chunk-translations/chunkSourceMap';
import { Logger } from './state/Logger';
import {
  getSourceMapRequest,
  type ViteSourceMapConfig,
} from './utils/sourceMapRequest';
import { jsxInsertionPass } from './passes/jsxInsertionPass';
import { holdsSourceJsx, lowerJsx } from './transform/jsx-source/lowerJsx';
import {
  GT_COMPONENT_TYPES,
  GT_IMPORT_SOURCES,
} from './utils/constants/gt/constants';
import { isTranslationComponent } from './utils/constants/gt/helpers';
import {
  importsComponent,
  isCompiledByReactCompiler,
} from './utils/parsing/importsComponent';
import { importsValue } from './utils/parsing/importsValue';
import { writeBack } from './transform/jsx-source/writeBack';
import type { JsxInsertion } from './processing/jsx-insertion/processCallExpression';
import {
  createPrecomputedMessageSupport,
  createRuntimeNotFoundWarning,
  PRECOMPUTED_MESSAGES_UNSUPPORTED_WARNING,
} from './transform/injection/precomputedMessageSupport';
import { runtimeTranslatePass } from './passes/runtimeTranslatePass';
import {
  hydrateSpliceDefaults,
  resolveSpliceConfig,
  type SpliceTranslationsState,
} from './transform/splice-translations/resolveSpliceConfig';
import {
  dropSpliceCatalogLoader,
  recordUnsplicedSite,
  renameSpliceHeaderCollisions,
} from './transform/splice-translations/spliceModuleTransform';
import {
  compareStrings,
  replaceSlotPlaceholders,
} from './transform/splice-translations/rewriteSpliceChunk';
import {
  emitSpliceBundle,
  finalizeSpliceBuild,
  type SpliceBundle,
  type SpliceEmitContext,
} from './transform/splice-translations/emitSpliceBundle';

export type {
  GTDeliveryConfig,
  GTInlineDeliveryOptions,
  GTSpliceDeliveryOptions,
  GTSpliceLiveSwitchOptions,
  GTSplitDeliveryOptions,
} from './config/pluginConfig';
import {
  importsMessageSource,
  taggedTemplateHashInjectionPass,
} from './passes/taggedTemplateHashInjectionPass';

/**
 * Architecture:
 *
 * Pass Pipeline:
 * - Pass 1: Collection — collect + calculate all data, check for violations, register + track
 * - Pass 2: Injection — inject the collected hashes
 *
 * Babel functions:
 * - 1-to-1 relationship with processing functions
 * - Handle (1) enter/exit scope (2) invoking processing function
 * - ex) JSXElement()
 *
 * Processing functions:
 * - Are dependent on the pass, so they have three categories: (1) collection, (2) injection, (3) shared/general
 * - Invoke transformation functions and utility functions
 * - ex) processJSXElement()
 * - Has the following file structure:
 * + processing
 * | sharedProcessingFunction.ts
 * | + collection
 * | | collectionProcessingFunction.ts
 * | + injection
 * | | injectionProcessingFunction.ts
 *
 * Transformation functions:
 * - Are AGNOSTIC to pass number
 * - MUST be stateful in some way
 * - ex) trackImportDeclaration()
 *
 * Utility functions:
 * - Are AGNOSTIC to pass number
 * - Are stateless
 * - ex) extractIdentifiersFromLVal()
 *
 * State:
 * - Includes classes for tracking state
 *
 * Currently no support for:
 * - namespaces and and modules
 */

const inlineGTConfigKeys = [
  'defaultLocale',
  'locales',
  'projectId',
  '_versionId',
  '_tagIds',
  'files',
] as const satisfies readonly (keyof GTConfig)[];

/**
 * GT Universal Plugin Options
 */
export interface GTUnpluginOptions
  extends PluginConfig, Pick<GTConfig, (typeof inlineGTConfigKeys)[number]> {}

const GT_SOURCES = Object.values(GT_IMPORT_SOURCES);
// Every package a pass follows an import from
const FOLLOWED_SOURCES = Array.from(
  new Set<string>([...GT_SOURCES, ...GT_MESSAGE_IMPORT_SOURCES])
);
// A module specifier holding an escape, as in 'gt\x2dreact', names its package only once parsed; only whitespace and comments may come between `from` and it
const ESCAPED_SPECIFIER =
  /\b(?:from|import)(?:\s|\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/|\/\/[^\n\r\u2028\u2029]*[\n\r\u2028\u2029])*['"][^'"\n]*\\/;
const TRANSLATION_COMPONENTS = Object.values(GT_COMPONENT_TYPES).filter(
  isTranslationComponent
);

export const createAfterReactCompilerWarning = (file: string) =>
  createDiagnosticMessage({
    source: '@generaltranslation/compiler',
    severity: 'Warning',
    whatHappened: 'The compiler was given a file React Compiler had compiled',
    why: 'another plugin runs it ahead of this one',
    reassurance:
      'The build continues, but in such a file each <T> is hashed in the browser and is not checked, and text that enableAutoJsxInjection would wrap is left untranslated',
    fix: 'List the General Translation plugin before the plugin that runs React Compiler',
    details: file,
  });

export const MISSING_GT_CONFIG_WARNING =
  '[@generaltranslation/compiler] No gtConfig found. Auto JSX injection and parsingFlags features require a gt.config.json. See https://generaltranslation.com/en/docs/react/concepts/compiler.';

const NODE_MODULES = /[\\/]node_modules[\\/]/;

function isDependency(id: string): boolean {
  if (!NODE_MODULES.test(id)) return false;
  try {
    // A workspace package is a link there when the bundler is told to keep links as they are
    return NODE_MODULES.test(fs.realpathSync(id));
  } catch {
    return true;
  }
}

const DELIVERY_CONFLICT_ERROR = createDiagnosticMessage({
  source: '@generaltranslation/compiler',
  severity: 'Error',
  whatHappened: 'Both delivery and experimentalSplitTranslations are set',
  why: "experimentalSplitTranslations is the same as delivery: { mode: 'split' }",
  fix: 'Remove experimentalSplitTranslations and keep delivery',
});

/**
 * The options of a build that splits translations by chunk: `delivery` in
 * split mode, else `experimentalSplitTranslations`.
 */
function getSplitTranslationsOptions(
  options: PluginConfig
): SplitTranslationsOptions | undefined {
  const { delivery } = options;
  if (!delivery) return options.experimentalSplitTranslations;
  if (delivery.mode !== 'split') return undefined;
  const { mode: _mode, ...split } = delivery;
  return { ...split, enabled: true };
}

type ViteSsrConfig = ViteSourceMapConfig & { build: { ssr?: unknown } };

/** Whether a transform runs for a server: a Vite 6+ environment says so, and older Vite builds and SSR loads do. */
function isServerTransform(
  context: unknown,
  buildsSsr: boolean,
  transformOptions: { ssr?: boolean } | undefined
): boolean {
  const consumer = (
    context as { environment?: { config?: { consumer?: string } } } | null
  )?.environment?.config?.consumer;
  return consumer === undefined
    ? buildsSsr || transformOptions?.ssr === true
    : consumer === 'server';
}

function shouldWarn(logLevel: PluginConfig['logLevel']): boolean {
  return logLevel !== 'silent' && logLevel !== 'error';
}

type GTConfigLoadResult =
  | {
      gtConfig: NonNullable<PluginConfig['gtConfig']>;
      status: 'loaded';
    }
  | {
      status: 'missing';
    }
  | {
      diagnostic: ReturnType<typeof describeConfigParseError>;
      status: 'invalid';
    };

function loadGTConfigFromCwd(): GTConfigLoadResult {
  // The compiler reads only the root config file.
  const configPath = path.join(process.cwd(), gtConfigFilePaths[0]);
  if (!fs.existsSync(configPath)) {
    return { status: 'missing' };
  }

  let config: unknown;
  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  } catch (error) {
    return {
      diagnostic: describeConfigParseError(error, configPath),
      status: 'invalid',
    };
  }
  const result = validateGTConfig(config, configPath);
  if (result.success) return { gtConfig: result.output, status: 'loaded' };
  return { diagnostic: result.diagnostic, status: 'invalid' };
}

function getInlineGTConfig(options: GTUnpluginOptions): GTConfig | undefined {
  const inlineGTConfig: GTConfig = {};
  const copy = <K extends (typeof inlineGTConfigKeys)[number]>(key: K) => {
    if (options[key] !== undefined) inlineGTConfig[key] = options[key];
  };
  inlineGTConfigKeys.forEach(copy);
  return Object.keys(inlineGTConfig).length ? inlineGTConfig : undefined;
}

function mergeGTConfigs(base: GTConfig, override: GTConfig): GTConfig {
  const mergedConfig = { ...base, ...override };
  if (!base.files && !override.files) return mergedConfig;

  const files = { ...base.files, ...override.files };
  if (base.files?.gt || override.files?.gt) {
    const gt = { ...base.files?.gt, ...override.files?.gt };
    if (base.files?.gt?.parsingFlags || override.files?.gt?.parsingFlags) {
      gt.parsingFlags = {
        ...base.files?.gt?.parsingFlags,
        ...override.files?.gt?.parsingFlags,
      };
    }
    files.gt = gt;
  }

  return { ...mergedConfig, files };
}

function resolveGTConfig(options: GTUnpluginOptions): GTConfigLoadResult {
  if (options.gtConfig) {
    return { gtConfig: options.gtConfig, status: 'loaded' };
  }

  const inlineGTConfig = getInlineGTConfig(options);
  const diskGTConfig = loadGTConfigFromCwd();
  if (!inlineGTConfig) return diskGTConfig;

  return {
    gtConfig:
      diskGTConfig.status === 'loaded'
        ? mergeGTConfigs(diskGTConfig.gtConfig, inlineGTConfig)
        : inlineGTConfig,
    status: 'loaded',
  };
}

/**
 * GT Universal Plugin - Main entry point
 *
 * Universal plugin for compile-time optimization of GT translation components
 * that works across webpack, Vite, Rollup, and other bundlers.
 */
const gtUnplugin = createUnplugin<GTUnpluginOptions | undefined>(
  (options = {}, meta) => {
    const gtConfigLoadResult = resolveGTConfig(options);
    const loadedGTConfig =
      gtConfigLoadResult.status === 'loaded'
        ? gtConfigLoadResult.gtConfig
        : undefined;
    const deliveryConflict =
      options.delivery !== undefined &&
      options.experimentalSplitTranslations !== undefined;
    const splitTranslations = deliveryConflict
      ? undefined
      : getSplitTranslationsOptions(options);
    const resolveChunkTranslationsOptions = () => {
      const split = getChunkTranslationsSplit(splitTranslations?.by);
      return resolveChunkTranslations(loadedGTConfig, {
        framework: meta.framework,
        compileTimeHash: options.compileTimeHash !== false,
        naming: getChunkTranslationsNaming(splitTranslations?.naming, split),
        regions: getRegionSplit(split, {
          requestCost: splitTranslations?.requestCost,
          previous: splitTranslations?.previous,
        }),
        minifyHashes: getMinifyHashes(splitTranslations?.minifyHashes),
      });
    };
    const chunkTranslationsResolution = getChunkTranslations(splitTranslations)
      ? resolveChunkTranslationsOptions()
      : undefined;
    const chunkTranslations =
      chunkTranslationsResolution && !('error' in chunkTranslationsResolution)
        ? chunkTranslationsResolution
        : undefined;
    const spliceResolution =
      !deliveryConflict && options.delivery?.mode === 'splice'
        ? resolveSpliceConfig(loadedGTConfig, options.delivery, {
            framework: meta.framework,
            compileTimeHash: options.compileTimeHash !== false,
          })
        : undefined;
    const spliceTranslations =
      spliceResolution && !('error' in spliceResolution)
        ? spliceResolution
        : undefined;
    const resolvedOptions: GTUnpluginOptions = {
      ...options,
      ...(loadedGTConfig ? { gtConfig: loadedGTConfig } : {}),
    };
    const findPrecomputedMessageSupport = createPrecomputedMessageSupport();
    // Each said once per build
    const warnedOfRuntime = { older: false, missing: false };
    let warnedOfReactCompiler = false;
    /**
     * Whether a file's messages are precomputed when the option is left out:
     * only when the GT runtime the file resolves is known to read them.
     */
    const precomputesMessages = (id: string): boolean => {
      const directory = path.dirname(id);
      const support = findPrecomputedMessageSupport(directory);
      if (support === true) return true;
      const reason = support === false ? 'older' : 'missing';
      if (!warnedOfRuntime[reason]) {
        warnedOfRuntime[reason] = true;
        if (shouldWarn(options.logLevel)) {
          console.warn(
            support === false
              ? PRECOMPUTED_MESSAGES_UNSUPPORTED_WARNING
              : createRuntimeNotFoundWarning(directory)
          );
        }
      }
      return false;
    };

    if (shouldWarn(options.logLevel)) {
      if (gtConfigLoadResult.status === 'missing') {
        console.warn(MISSING_GT_CONFIG_WARNING);
      } else if (gtConfigLoadResult.status === 'invalid') {
        console.warn(
          createDiagnosticMessage({
            source: '@generaltranslation/compiler',
            severity: 'Warning',
            reassurance:
              'The build continues without auto JSX injection and parsingFlags features',
            ...gtConfigLoadResult.diagnostic,
          })
        );
      }
    }

    // Debug manifest: accumulates hash → jsxChildren across all files
    const debugManifest = resolvedOptions._debugHashManifest
      ? new Map<string, unknown>()
      : undefined;

    const gtFiles = resolvedOptions.gtConfig?.files?.gt;
    // Vite's build() sets NODE_ENV after plugins are created, so read it when each hook runs, as transforms do
    const isProduction = () => process.env.NODE_ENV === 'production';
    let viteConfig: ViteSourceMapConfig | undefined;
    // Whether Vite builds for a server, which reads no spliced chunk
    let buildsSsr = false;
    const keepViteConfig = (config: ViteSsrConfig) => {
      viteConfig = config;
      buildsSsr = Boolean(config.build.ssr);
    };

    const plugin: UnpluginOptions = {
      name: '@generaltranslation/GT_PLUGIN',
      vite: { configResolved: keepViteConfig },
      buildStart() {
        if (!isProduction()) return;
        if (deliveryConflict) throw new Error(DELIVERY_CONFLICT_ERROR);
        if (
          chunkTranslationsResolution &&
          'error' in chunkTranslationsResolution
        ) {
          throw new Error(chunkTranslationsResolution.error);
        }
        if (spliceResolution && 'error' in spliceResolution) {
          throw new Error(spliceResolution.error);
        }
      },
      transformInclude(id: string) {
        // The files gt generate reads: the app's own source, and no dependency
        return (
          !isDependency(id) &&
          (id.endsWith('.tsx') ||
            id.endsWith('.jsx') ||
            id.endsWith('.ts') ||
            id.endsWith('.js'))
        );
      },
      transform(code: string, id: string, transformOptions?: unknown) {
        const transformsForServer = isServerTransform(
          this,
          buildsSsr,
          transformOptions as { ssr?: boolean } | undefined
        );
        // Initialize processing state
        const state = initializeState(
          resolvedOptions,
          id,
          chunkTranslations,
          transformsForServer ? undefined : spliceTranslations
        );
        if (debugManifest) state.debugManifest = debugManifest;
        try {
          // Skip transformation if not needed
          if (
            state.settings.disableBuildChecks &&
            !state.settings.compileTimeHash
          ) {
            return null;
          }

          // The passes start from an import of a GT package, so a file that names none is not parsed
          const spliceCallee =
            state.settings.spliceTranslations?.liveSwitchCallee;
          if (
            !state.settings.enableAutoJsxInjection &&
            !FOLLOWED_SOURCES.some((source) => code.includes(source)) &&
            !ESCAPED_SPECIFIER.test(code) &&
            !(
              state.settings.spliceTranslations &&
              (code.includes('__gt') ||
                (spliceCallee != null && code.includes(spliceCallee)))
            )
          ) {
            return null;
          }

          // Parse the code into AST
          const ast = parser.parse(code, {
            sourceType: 'module',
            // In a .ts file `<T>value` is a type assertion, not an element. The rest is syntax a file may hold before TypeScript is compiled away.
            plugins: [
              ...(id.endsWith('.ts') ? [] : (['jsx'] as const)),
              'typescript',
              'decorators-legacy',
              'decoratorAutoAccessors',
              'importAttributes',
              'explicitResourceManagement',
            ],
            allowImportExportEverywhere: true,
            allowReturnOutsideFunction: true,
          });
          // Without automatic injection the JSX passes act only on translation components, so a file that imports none has nothing for them
          const readsJsx =
            state.settings.enableAutoJsxInjection ||
            importsComponent(ast.program);
          // A file no JSX transform has run on yet: the passes read a lowered copy, and what they write is written back onto its JSX
          const lowered =
            readsJsx && holdsSourceJsx(ast) ? lowerJsx(ast) : undefined;
          const jsxAst = lowered?.ast ?? ast;

          if (
            state.settings.chunkTranslations &&
            canImportChunkTranslations(ast.program, code)
          ) {
            state.chunkTranslations = { imports: new Set() };
          }

          // React Compiler moves the children of an element into variables, which read as values the app computes
          const readsCompiledByReact = isCompiledByReactCompiler(ast);
          if (readsCompiledByReact) {
            // Its <T> are hashed when the app runs, which a build with hash minification has to say
            if (importsValue(ast, GT_SOURCES, TRANSLATION_COMPONENTS, true)) {
              recordRuntimeReader(undefined, state);
              recordUnsplicedSite(state, 'file React Compiler compiled');
            }
            if (!warnedOfReactCompiler) {
              warnedOfReactCompiler = true;
              if (shouldWarn(options.logLevel)) {
                console.warn(createAfterReactCompilerWarning(id));
              }
            }
          }

          // Pass 1: Jsx insertion
          const insertions: JsxInsertion[] = [];
          if (state.settings.enableAutoJsxInjection && !readsCompiledByReact) {
            traverse(
              jsxAst,
              jsxInsertionPass(
                state,
                lowered && ((insertion) => insertions.push(insertion))
              )
            );
          }

          // Pass 2: Collection
          if (readsJsx && !readsCompiledByReact) {
            traverse(jsxAst, collectionPass(state));
          }

          // Handle errors
          if (handleErrors(state)) {
            return null;
          }

          // Pass 3: Injection (<T> hashes), gated on the compileTimeHash setting
          const hasCollectionContent = state.stringCollector.hasContent();
          const injectionRan =
            hasCollectionContent && state.settings.compileTimeHash;

          if (injectionRan) {
            traverse(jsxAst, injectionPass(state));
          }
          if (lowered && (injectionRan || insertions.length > 0)) {
            writeBack(ast, lowered, insertions);
          }

          // Pass 3b: $_hash injection for tagged templates
          if (state.settings.compileTimeHash && importsMessageSource(ast)) {
            traverse(
              ast,
              taggedTemplateHashInjectionPass(
                state,
                resolvedOptions.precomputeMessages === undefined
                  ? () => precomputesMessages(id)
                  : undefined
              )
            );
          }

          // Pass 4: Runtime translate (dev hot reload)
          if (state.settings.devHotReload.jsx && hasCollectionContent) {
            traverse(ast, runtimeTranslatePass(state));
          }

          const chunkTranslationsChanged = finishChunkTranslationsFile(
            ast,
            state
          );
          let spliceChanged = false;
          if (state.settings.spliceTranslations !== undefined) {
            const droppedLoader = dropSpliceCatalogLoader(ast);
            const renamedCollisions = renameSpliceHeaderCollisions(
              ast,
              state.settings.spliceTranslations.liveSwitchCallee
                ? [state.settings.spliceTranslations.liveSwitchCallee]
                : []
            );
            spliceChanged = droppedLoader || renamedCollisions;
          }

          // Generate code if any pass modified the AST
          if (
            !chunkTranslationsChanged &&
            !spliceChanged &&
            !injectionRan &&
            state.statistics.jsxInsertionsCount === 0 &&
            state.statistics.runtimeTranslateCount === 0 &&
            state.statistics.taggedTemplateHashInjectionsCount === 0
          ) {
            return null;
          }

          const sourceMap = getSourceMapRequest(
            meta.framework,
            this,
            viteConfig,
            code,
            id
          );
          const output = generate(
            ast,
            {
              retainLines: true,
              compact: false,
              ...(sourceMap && {
                sourceMaps: true,
                sourceFileName: id,
                inputSourceMap: sourceMap.inputSourceMap,
              }),
            },
            code
          );
          return { code: output.code, map: output.map };
        } catch (error) {
          // If the error is an instance of InvalidLibraryUsageError, throw it
          if (error instanceof InvalidLibraryUsageError) {
            throw error;
          }

          // Otherwise, log the error
          state.logger.logError(`Error processing ${id}: ${error}`);
          return null;
        }
      },
      buildEnd() {
        if (debugManifest && debugManifest.size > 0) {
          const fs = require('fs');
          const path = require('path');
          const outPath = path.resolve(
            process.cwd(),
            '_gt_debug_hash_manifest.json'
          );
          const manifest = Object.fromEntries(debugManifest);
          fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2));
          // eslint-disable-next-line no-console
          console.log(
            `[gt-compiler] Debug hash manifest written to ${outPath} (${debugManifest.size} entries)`
          );
        }
      },
    };
    // Before every other transform, so each file is read as it was written. Vite and Rollup read `order`, which unplugin's hook type leaves out; webpack and rspack order their loaders by `enforce`.
    plugin.transform = {
      order: 'pre',
      handler: plugin.transform,
    } as UnpluginOptions['transform'];
    if (meta.framework === 'webpack' || meta.framework === 'rspack') {
      plugin.enforce = 'pre';
    }
    if (spliceTranslations) {
      return withSpliceHooks(plugin, spliceTranslations, {
        isProduction,
        keepViteConfig,
        warns: shouldWarn(options.logLevel),
      });
    }
    if (!chunkTranslations || !gtFiles) return plugin;

    // What writes the startup script of each entry chunk the last build wrote, by its file
    let startupScripts = new Map<string, (base: string) => string>();
    // The chunks whose dynamic import needs a translations file
    let imported = new Set<string>();
    // Whether loading the first chunk loads the second
    let isLoadedWith: (chunk: string, other: string) => boolean = () => false;
    // The chunk import map the last build wrote its lists with, and the
    // names those lists hold the imported chunks under
    let importMap: ChunkImportMap | undefined;
    let importedNames: ChunkImportMap | undefined;
    // Where the build's files are served from and its assets go: Vite's `base` and `build.assetsDir`
    let base = '';
    let assetsDir = '';
    // What the bundler's `options` and `outputOptions` hooks received, which
    // say when a module runs; `generateBundle` gets options that do not
    let inputOptions: Parameters<typeof initialisesModulesLazily>[1] = {};
    let outputOptions: Parameters<typeof initialisesModulesLazily>[0] = {};
    const { regions } = chunkTranslations;
    const keepOptions = regions && {
      options(received: typeof inputOptions) {
        inputOptions = received ?? {};
        return null;
      },
      outputOptions(received: typeof outputOptions) {
        outputOptions = received ?? {};
        return null;
      },
    };
    function writeRegions(
      context: {
        emitFile: (file: never) => unknown;
        getModuleInfo: (id: string) => RegionModuleInfo | null;
      },
      bundle: Record<string, { type: string }>
    ) {
      const written = writeRegionTranslations(
        bundle,
        { ...chunkTranslations!, regions: regions! },
        {
          gtFiles: gtFiles!,
          base,
          assetsDir,
          emitFile: (file) => context.emitFile(file as never),
          getModuleInfo: (id) => context.getModuleInfo(id),
          isLazy: initialisesModulesLazily(outputOptions, inputOptions),
        }
      );
      if (shouldWarn(options.logLevel)) {
        if (written.missingPrevious) {
          console.warn(createMissingPreviousWarning(regions!.previous!));
        }
        if (
          written.stats.isConservative &&
          written.stats.conservativeMessages
        ) {
          console.warn(
            createConservativeSplitMessage(written.stats.conservativeMessages)
          );
        }
      }
      if (options.logLevel === 'debug') {
        const {
          loads,
          regions: count,
          files,
          comparisons,
          startupMessages,
          startupBytes,
          entryMessages,
          entryBytes,
        } = written.stats;
        new Logger(options.logLevel).logDebug(
          `Split the chunk translations by module: ${loads} entries and dynamic imports, ${count} groups of messages that the same ones need, ${files} files after ${comparisons} comparisons. The files every page requests as it starts hold ${startupMessages} messages (${startupBytes} B), of which the entries read ${entryMessages} (${entryBytes} B). Replayed every entry and import against those files: each holds every message it reads`
        );
      }
      return written;
    }
    function generateBundle(
      this: {
        emitFile: (file: never) => unknown;
        getModuleInfo: (id: string) => RegionModuleInfo | null;
      },
      _outputOptions: unknown,
      bundle: Record<string, { type: string }>
    ): void {
      if (!isProduction()) return;
      const written = regions
        ? writeRegions(this, bundle)
        : writeChunkTranslations(bundle, chunkTranslations!, {
            gtFiles: gtFiles!,
            base,
            assetsDir,
            emitFile: (file) => this.emitFile(file as never),
          });
      startupScripts = written.startupScripts;
      imported = written.imported;
      isLoadedWith = written.isLoadedWith;
      importMap = written.importMap;
      importedNames = written.importedNames;
      if (!shouldWarn(options.logLevel)) return;
      if (written.missingLocales.length) {
        console.warn(createMissingTranslationsWarning(written.missingLocales));
      }
      if (!chunkTranslations!.starts) {
        console.warn(UNSTARTED_APP_WARNING);
      } else if (written.bundledCatalogs.length) {
        console.warn(createBundledCatalogsWarning(written.bundledCatalogs));
      }
      if (written.unsplit.length) {
        console.warn(createUnsplitTranslationsMessage(written.unsplit));
      }
      const unknownReaders = chunkTranslations!.runtimeReaders?.unknown;
      if (unknownReaders?.size) {
        console.warn(
          createRuntimeHashesWarning(
            [...unknownReaders]
              .map((file) => path.relative(process.cwd(), file))
              .sort()
          )
        );
      }
    }
    // Chunks are rendered once every module is compiled, so every call site is known
    function renderChunk(
      code: string,
      chunk?: { fileName: string },
      rendered?: { sourcemap?: boolean | string }
    ) {
      if (!isProduction()) return null;
      const tracked =
        chunk && rendered?.sourcemap ? trackReplacements(code) : undefined;
      const withMap = (rewritten: string) =>
        chunk && tracked?.replacements
          ? {
              code: rewritten,
              map: generateReplacementsMap(
                code,
                chunk.fileName,
                tracked.replacements
              ),
            }
          : rewritten;
      // Before the chunk is named, so its name follows from its ids
      const minified = chunkTranslations!.minifiedIds
        ? (minifyChunk(
            code,
            chunkTranslations!.minifiedIds,
            tracked?.replace
          ) ?? code)
        : code;
      const passed = passPreloads(minified, tracked?.replace);
      if (!passed.includes(UNSPLIT_LOADER_PLACEHOLDER)) {
        return passed === code ? null : withMap(passed);
      }
      const unsplit = getUnsplitTranslations(
        loadChunkTranslationsTable(gtFiles!, chunkTranslations!),
        chunkTranslations!
      );
      const started = replaceUnsplitLoader(
        passed,
        Object.keys(unsplit).length > 0,
        tracked?.replace
      );
      return started === undefined ? null : withMap(started);
    }
    // The bundler's options say whether it writes a chunk import map
    const readBundlerOptions = (bundlerOptions: unknown): null => {
      chunkTranslations.importMap = getChunkImportMapOptions(bundlerOptions);
      return null;
    };
    // After Vite has listed the chunks each dynamic import preloads
    const nameImportedChunks = {
      order: 'post',
      handler(
        _outputOptions: unknown,
        bundle: Record<
          string,
          {
            type: string;
            fileName: string;
            dynamicImports?: string[];
            source?: unknown;
          } & BundledChunk
        >
      ): void {
        if (!isProduction()) return;
        const needsFiles = (target: string) => imported.has(target);
        // The import map is not read from the bundle again: a plugin may
        // have rewritten it since the lists were written, and what is
        // written at an import must be a name the lists know its chunk by
        const describeChunk = describeChunks(importMap);
        // An import that loads translations and that nothing gates: one the
        // build could not read is its failure, one it never wrapped is not
        const unread: UngatedImports[] = [];
        const unwrapped: UngatedImports[] = [];
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== 'chunk' || typeof chunk.code !== 'string')
            continue;
          const source = { fileName: chunk.fileName, code: chunk.code };
          const ungated = findUngatedImports(
            chunk,
            findImportedChunks(source, importMap),
            needsFiles,
            isLoadedWith
          );
          // The chunk is minified by now, so a replacement moves the rest of its line
          const tracked = chunk.map ? trackReplacements(chunk.code) : undefined;
          const replaced = replaceImportedChunks(
            source,
            needsFiles,
            importMap,
            importedNames,
            tracked?.replace
          );
          if (replaced.code !== chunk.code) {
            chunk.code = replaced.code;
            if (tracked?.replacements) {
              moveChunkMap(bundle, chunk, source.code, tracked.replacements);
            }
          }
          if (ungated) {
            (replaced.unread ? unread : unwrapped).push({
              ...ungated,
              targets: ungated.targets.map(describeChunk),
            });
          }
        }
        if (unread.length) throw new Error(createUnreadImportsError(unread));
        if (unwrapped.length && shouldWarn(options.logLevel)) {
          console.warn(createUngatedImportsWarning(unwrapped));
        }
      },
    };
    return [
      {
        ...plugin,
        vite: {
          ...plugin.vite,
          configResolved(
            config: ViteSourceMapConfig & {
              base: string;
              build: { assetsDir: string };
            }
          ) {
            keepViteConfig(config);
            base = config.base;
            assetsDir = config.build.assetsDir;
          },
          ...keepOptions,
          renderChunk,
          generateBundle,
          transformIndexHtml: {
            order: 'post',
            handler(
              _html: string,
              context: { path: string; chunk?: { fileName: string } }
            ) {
              const renderScript =
                context.chunk && startupScripts.get(context.chunk.fileName);
              return renderScript
                ? [
                    {
                      tag: 'script',
                      children: renderScript(getPageBase(base, context.path)),
                      injectTo: 'head-prepend',
                    },
                  ]
                : undefined;
            },
          },
        },
      },
      {
        // After the plugins that write dynamic imports, such as Vite's glob imports
        name: '@generaltranslation/GT_PLUGIN:chunk-translations',
        enforce: 'post',
        vite: {
          options: readBundlerOptions,
          generateBundle: nameImportedChunks,
        },
        transformInclude(id: string) {
          return !isDependency(id);
        },
        async transform(code: string, id: string) {
          if (!isProduction() || !code.includes('import(')) return null;
          // A module that cannot reach gt-react keeps its imports as they are
          const { resolve } = this as unknown as {
            resolve?: (source: string, importer: string) => Promise<unknown>;
          };
          if (
            resolve &&
            !(await resolve.call(this, CHUNK_TRANSLATIONS_SOURCE, id))
          ) {
            return null;
          }
          return (wrapDynamicImports(
            code,
            id,
            chunkTranslations.naming,
            regions !== undefined,
            chunkTranslations.minifiedIds !== undefined
          ) ?? null) as never;
        },
      },
    ] as UnpluginOptions[];
  }
);

type SpliceViteConfig = ViteSsrConfig & {
  root: string;
  base: string;
  consumer?: 'client' | 'server';
  build: { outDir: string; write?: boolean };
  html?: { cspNonce?: string };
};

/**
 * The part of a Vite plugin context the splice hooks read: Vite 6 and later
 * share one plugin across environments, such as TanStack Start's client and
 * ssr builds, so each hook reads the environment it runs in.
 */
type SpliceHookContext = {
  environment?: { name: string; config: SpliceViteConfig };
};

/** Vite's `experimental.renderBuiltUrl`, as `RenderBuiltAssetUrl` types it. */
type RenderBuiltUrl = (
  filename: string,
  type: {
    type: 'public' | 'asset';
    hostId: string;
    hostType: 'js' | 'css' | 'html';
    ssr: boolean;
  }
) => string | { relative?: boolean; runtime?: string } | undefined;

type ViteUserBuildConfig = {
  build?: {
    ssr?: unknown;
    modulePreload?: boolean | { resolveDependencies?: unknown };
  };
  experimental?: { renderBuiltUrl?: RenderBuiltUrl };
};

const JS_DEPENDENCY = /\.[cm]?js$/;

/**
 * Makes a client chunk name the JavaScript files it loads relative to its
 * own URL, as `base: './'` does, so a chunk served under a locale's prefix
 * loads that locale's copies. Other URLs are left to `user`.
 */
function relativeChunkUrls(user: RenderBuiltUrl | undefined): RenderBuiltUrl {
  return (filename, type) => {
    const rendered = user?.(filename, type);
    if (rendered !== undefined) return rendered;
    return !type.ssr &&
      type.hostType === 'js' &&
      type.type === 'asset' &&
      JS_DEPENDENCY.test(filename)
      ? { relative: true }
      : undefined;
  };
}

/** Drops the JavaScript a lazy chunk preloads, whose URLs name the default locale's copies. */
function preloadsNoChunks(
  _filename: string,
  dependencies: string[],
  { hostType }: { hostType: 'html' | 'js' }
): string[] {
  return hostType === 'js'
    ? dependencies.filter((dependency) => !JS_DEPENDENCY.test(dependency))
    : dependencies;
}

type SpliceTarget = {
  splices: boolean;
  root: string;
  outDir: string;
  base: string;
  cspNonce: string | undefined;
  writes: boolean;
};

function readSpliceTarget(config: SpliceViteConfig): SpliceTarget {
  return {
    splices:
      config.consumer === undefined
        ? !config.build.ssr
        : config.consumer === 'client',
    root: config.root,
    outDir: path.resolve(config.root, config.build.outDir),
    base: config.base,
    cspNonce: config.html?.cspNonce,
    writes: config.build.write !== false,
  };
}

/**
 * The plugin of a build that splices translations: once the bundler renders
 * a chunk, its slot placeholders become `__gt[k]`; once the chunks are
 * minified and named, each gets its header and the build emits what gt-edge
 * serves them with; once they are written, the build checks them. Only
 * client builds splice.
 */
function withSpliceHooks(
  plugin: UnpluginOptions,
  state: SpliceTranslationsState,
  {
    isProduction,
    keepViteConfig,
    warns,
  }: {
    isProduction: () => boolean;
    keepViteConfig: (config: ViteSsrConfig) => void;
    warns: boolean;
  }
): UnpluginOptions {
  // The last resolved config, for Vite versions without environments
  let resolved: SpliceTarget | undefined;
  // The directory each environment's build emitted a manifest into, which closeBundle then checks
  const emitted = new Map<string, string>();
  // The header of each rendered chunk, by the name it was rendered under
  const headers = new Map<string, string>();
  const targetOf = (context: unknown): SpliceTarget | undefined => {
    const environment = (context as SpliceHookContext | undefined)
      ?.environment;
    return environment ? readSpliceTarget(environment.config) : resolved;
  };
  const splicesIn = (context: unknown): boolean =>
    isProduction() && targetOf(context)?.splices === true;
  const environmentName = (context: unknown) =>
    (context as SpliceHookContext | undefined)?.environment?.name ?? '';
  return {
    ...plugin,
    async buildStart(this: UnpluginBuildContext) {
      await plugin.buildStart?.call(this);
      if (!splicesIn(this)) return;
      await hydrateSpliceDefaults(state);
      const { base } = targetOf(this)!;
      if (base !== '/') throw new Error(createNonRootBaseError(base));
    },
    vite: {
      ...plugin.vite,
      config(userConfig: ViteUserBuildConfig, env: { command: string }) {
        const build = userConfig.build;
        if (env.command !== 'build' || build?.ssr) return undefined;
        // With one hash per locale, every chunk a localized chunk loads is under the same prefix
        if (state.hashStrategy === 'locale') {
          return {
            experimental: {
              renderBuiltUrl: relativeChunkUrls(
                userConfig.experimental?.renderBuiltUrl
              ),
            },
          };
        }
        const preload = build?.modulePreload;
        if (
          preload === false ||
          (typeof preload === 'object' && preload.resolveDependencies)
        ) {
          return undefined;
        }
        return {
          build: { modulePreload: { resolveDependencies: preloadsNoChunks } },
        };
      },
      configResolved(config: SpliceViteConfig) {
        keepViteConfig(config);
        resolved = readSpliceTarget(config);
      },
      renderStart() {
        if (!splicesIn(this)) return;
        // Slots are named by content, so they stay valid across rebuilds whose modules are cached
        state.chunkSlots.clear();
        headers.clear();
        emitted.delete(environmentName(this));
      },
      renderChunk(code: string, chunk: { fileName: string }) {
        if (!splicesIn(this)) return null;
        const rewritten = replaceSlotPlaceholders(code, chunk.fileName, state);
        if (!rewritten) return null;
        headers.set(chunk.fileName, rewritten.headerLine);
        // Every column stays where it was, so the source map does too
        return { code: rewritten.code, map: null };
      },
      // The header is written after minification, but names the chunk with what it holds
      augmentChunkHash(chunk: { fileName: string }) {
        if (!splicesIn(this)) return undefined;
        return headers.get(chunk.fileName);
      },
      generateBundle: {
        order: 'post',
        async handler(
          this: SpliceEmitContext,
          outputOptions: { dir?: string } | undefined,
          bundle: SpliceBundle
        ) {
          if (!splicesIn(this)) return;
          const target = targetOf(this)!;
          const { missingLocales, invalidTranslations } =
            await emitSpliceBundle(this, bundle, state, {
              base: target.base,
              cspNonce: target.cspNonce,
            });
          emitted.set(
            environmentName(this),
            outputOptions?.dir
              ? path.resolve(target.root, outputOptions.dir)
              : target.outDir
          );
          const unsplicedSites = state.unspliced.size
            ? [...state.unspliced].sort(compareStrings)
            : [];
          state.unspliced.clear();
          if (!warns) return;
          if (missingLocales.length) {
            console.warn(
              createMissingSpliceTranslationsWarning(missingLocales)
            );
          }
          if (invalidTranslations.length) {
            console.warn(
              createInvalidSpliceTranslationsWarning(invalidTranslations)
            );
          }
          if (unsplicedSites.length) {
            console.warn(createUnsplicedSitesWarning(unsplicedSites));
          }
        },
      },
      async closeBundle() {
        const name = environmentName(this);
        const outDir = emitted.get(name);
        if (!isProduction() || !targetOf(this)?.writes || !outDir) return;
        emitted.delete(name);
        await finalizeSpliceBuild(outDir, state);
      },
    },
  };
}

const createNonRootBaseError = (base: string) =>
  createDiagnosticMessage({
    source: '@generaltranslation/compiler',
    severity: 'Error',
    whatHappened: "delivery: 'splice' currently requires Vite base to be '/'",
    why: `base is "${base}", and gt-edge serves each localized chunk and document from the root`,
    fix: "Set base to '/', or use another delivery mode",
  });

const createMissingSpliceTranslationsWarning = (locales: string[]) =>
  createDiagnosticMessage({
    source: '@generaltranslation/compiler',
    severity: 'Warning',
    whatHappened: `Spliced no translations for ${locales.map((locale) => `"${locale}"`).join(', ')}`,
    why: 'files.gt.output has no translations file for them',
    reassurance: 'Those locales render the source text',
    fix: 'Add their translation files and build again',
  });

const createInvalidSpliceTranslationsWarning = (translations: string[]) =>
  createDiagnosticMessage({
    source: '@generaltranslation/compiler',
    severity: 'Warning',
    whatHappened:
      'Some translations do not match their source message and were not spliced',
    reassurance: 'Those messages render the source text in their locale',
    fix: 'Translate those messages again and build again',
    details: translations,
  });

const createUnsplicedSitesWarning = (sites: string[]) =>
  createDiagnosticMessage({
    source: '@generaltranslation/compiler',
    severity: 'Warning',
    whatHappened: "Some call sites cannot be spliced with delivery: 'splice'",
    why: 'msg templates, t templates that are not static, <T> with derived content or a written hash, and files React Compiler compiled read their translation by hash at runtime, and a spliced build loads no catalog',
    reassurance: 'They render the source text in every target locale',
    fix: 'Write those messages as static t templates or <T>',
    details: sites,
  });

// Export the unplugin with different bundler integrations
export default gtUnplugin;
export const webpack = gtUnplugin.webpack;
export const vite = gtUnplugin.vite;
export const rollup = gtUnplugin.rollup;
export const rspack = gtUnplugin.rspack;
export const esbuild = gtUnplugin.esbuild;
