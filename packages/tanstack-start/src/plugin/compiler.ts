import fs from 'node:fs';
import { createRequire } from 'node:module';
import type { Plugin } from 'vite';
import { readConfigFile } from './configModule';
import {
  autoJsxInjectionCompilerWarning,
  chunkHashStrategyWarning,
  createCompilerUnresolvedWarning,
} from './diagnostics';
import type {
  GTTanstackStartCompilerOptions,
  GTTanstackStartRuntimeOptions,
} from './types';

type SpliceCookieNames = Pick<
  GTTanstackStartRuntimeOptions,
  'localeCookieName' | 'enableI18nCookieName'
>;

const NODE_MODULES_PATTERN = /[\\/]node_modules[\\/]/;

// A delivery that splits or splices translations adds plugins after the transform
type CompilerVitePlugin = (
  options: Record<string, unknown>
) => Plugin | Plugin[];

export function createCompilerPlugin(
  { type = 'none', ...compilerSettings }: GTTanstackStartCompilerOptions = {},
  configFile: string,
  cookieNames: SpliceCookieNames
): { compilerPlugins: Plugin[]; warnings: string[] } {
  const warnings: string[] = [];
  const enabled = type === 'babel';
  const gtConfig = fs.existsSync(configFile)
    ? readConfigFile(configFile)
    : undefined;
  // The gt CLI extracts auto-injected JSX when gt.config.json enables it, so
  // those translations only resolve if the compiler injects the same JSX.
  const autoJsxInjection =
    compilerSettings.enableAutoJsxInjection ??
    gtConfig?.files?.gt?.parsingFlags?.enableAutoJsxInjection;
  if (autoJsxInjection && !enabled) {
    warnings.push(autoJsxInjectionCompilerWarning);
  }
  if (!enabled) return { compilerPlugins: [], warnings };
  if (
    compilerSettings.delivery?.mode === 'splice' &&
    compilerSettings.delivery.hashStrategy === 'chunk'
  ) {
    warnings.push(chunkHashStrategyWarning);
  }

  // Loaded only when enabled, so apps that do not opt in never load Babel.
  let gtCompiler: CompilerVitePlugin;
  try {
    gtCompiler = createRequire(import.meta.url)(
      '@generaltranslation/compiler'
    ).vite;
  } catch (error) {
    warnings.push(createCompilerUnresolvedWarning(error));
    return { compilerPlugins: [], warnings };
  }

  // The compiler spreads options over its defaults, so an explicit undefined
  // would erase a default.
  const definedSettings = Object.fromEntries(
    Object.entries(compilerSettings).filter(([, value]) => value !== undefined)
  );

  const plugins = gtCompiler({
    ...definedSettings,
    ...(compilerSettings.delivery?.mode === 'splice' && {
      delivery: withServerRenderedSpliceDefaults(
        compilerSettings.delivery,
        cookieNames
      ),
    }),
    ...(gtConfig ? { gtConfig } : {}),
    autoJsxImportSource: 'gt-tanstack-start',
  });

  return {
    compilerPlugins: (Array.isArray(plugins) ? plugins : [plugins]).map(
      adaptCompilerPlugin
    ),
    warnings,
  };
}

type SpliceDelivery = Extract<
  NonNullable<GTTanstackStartCompilerOptions['delivery']>,
  { mode: 'splice' }
>;

/**
 * A server-rendered app's documents link its chunks, so each locale's chunks
 * share one hash (relative imports between them resolve under its prefix),
 * the build writes no document, and the locale is the path's prefix. The
 * runtime's cookie names are the splice's, so its manifest reads the same ones.
 */
function withServerRenderedSpliceDefaults(
  delivery: SpliceDelivery,
  { localeCookieName, enableI18nCookieName }: SpliceCookieNames
): SpliceDelivery {
  const cookieName = delivery.cookieName ?? localeCookieName;
  const enableI18n = delivery.enableI18nCookieName ?? enableI18nCookieName;
  return {
    ...delivery,
    ...(cookieName !== undefined && { cookieName }),
    ...(enableI18n !== undefined && { enableI18nCookieName: enableI18n }),
    hashStrategy: delivery.hashStrategy ?? 'locale',
    documents: delivery.documents ?? false,
    routing: delivery.routing ?? 'path',
  };
}

/**
 * Skips node_modules: the compiler transforms every .js/.ts/.jsx/.tsx module,
 * so it would otherwise parse dependencies with Babel. The hook filter lets
 * Vite skip the call entirely; the handler check covers Vite versions without
 * hook filters.
 */
function adaptCompilerPlugin(plugin: Plugin): Plugin {
  const transform = plugin.transform;
  if (!transform) return plugin;
  const handler =
    typeof transform === 'function' ? transform : transform.handler;
  return {
    ...plugin,
    transform: {
      // The compiler asks to run before the other transforms
      ...(typeof transform === 'object' && { order: transform.order }),
      filter: { id: { exclude: NODE_MODULES_PATTERN } },
      handler(code, id, transformOptions) {
        if (NODE_MODULES_PATTERN.test(id)) return null;
        return handler.call(this, code, getCompilerId(id), transformOptions);
      },
    },
  };
}

/**
 * TanStack Router code-splitting moves route components into virtual modules
 * such as `index.tsx?tsr-split=component`, and code shared by several split
 * groups into `index.tsx?tsr-shared=1`. The compiler only accepts ids that end
 * in a source extension, so it gets the file path for those modules. Other
 * query ids (?raw, ?url, ...) stay unchanged and are skipped by the compiler.
 */
function getCompilerId(id: string): string {
  const queryStart = id.indexOf('?');
  if (queryStart === -1) return id;
  const query = new URLSearchParams(id.slice(queryStart + 1));
  return query.has('tsr-split') || query.has('tsr-shared')
    ? id.slice(0, queryStart)
    : id;
}
