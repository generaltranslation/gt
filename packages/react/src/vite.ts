import { createRequire } from 'node:module';
import path from 'node:path';
import type {
  GTCompilerOptions,
  GTConfig,
  GTParsingFlags,
} from 'generaltranslation';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import { credentialEnvNames } from 'generaltranslation/internal';
import { loadEnv, type InlineConfig, type Plugin } from 'vite';

const apiKeyEnvPrefixError = createDiagnosticMessage({
  source: 'gt-react',
  severity: 'Error',
  whatHappened: "Vite's envPrefix matches GT_API_KEY",
  why: 'Vite inlines every variable that matches envPrefix into client code, including production builds, where anyone can read it',
  fix: 'Remove the prefix that matches GT_ from envPrefix in your Vite config. gtReact() already passes GT_PROJECT_ID to client code, and GT_API_KEY only while the dev server runs',
});

function createCompilerUnresolvedError(error: unknown): string {
  return createDiagnosticMessage({
    source: 'gt-react',
    severity: 'Error',
    whatHappened:
      'gtReact() was given compiler options, but @generaltranslation/compiler could not be resolved',
    fix: 'Install @generaltranslation/compiler, or call gtReact() without options',
    details: formatDiagnosticErrorDetails(error),
  });
}

export type GTReactDeliveryConfig =
  | { mode: 'inline' }
  | {
      mode: 'split';
      by?: 'chunk' | 'module';
      minifyHashes?: boolean;
      naming?: 'token' | 'map';
      requestCost?: number;
      previous?: string;
    }
  | {
      mode: 'splice';
      emit?: 'runtime' | 'static';
      hashStrategy?: 'chunk' | 'locale';
      liveSwitch?:
        | boolean
        | {
            callee?: string;
            slotsPrefix?: string;
            switchPath?: string;
            maxBatch?: number;
            slotsCacheControl?: string;
          };
      chunkPrefix?: string;
      headersPrefix?: string;
      routing?: 'cookie' | 'path' | 'header' | 'custom';
      documents?: 'spa' | false;
      cookieName?: string;
      enableI18nCookieName?: string;
      localeHeader?: string;
    };

/** The options accepted by `gtReact(options)` and forwarded to `@generaltranslation/compiler`. */
export type GTReactVitePluginOptions = GTCompilerOptions &
  Pick<GTParsingFlags, 'autoderive' | 'devHotReload'> &
  Pick<
    GTConfig,
    | 'defaultLocale'
    | 'locales'
    | 'projectId'
    | '_versionId'
    | '_tagIds'
    | 'files'
  > & {
    gtConfig?: Partial<GTConfig>;
    autoJsxImportSource?: string;
    precomputeMessages?: boolean;
    delivery?: GTReactDeliveryConfig;
    experimentalSplitTranslations?: {
      enabled?: boolean;
      by?: 'chunk' | 'module';
      minifyHashes?: boolean;
      naming?: 'token' | 'map';
      requestCost?: number;
      previous?: string;
    };
    /** Optional app root directory to resolve `@generaltranslation/compiler` from. */
    root?: string;
  };

type CompilerVitePlugin = (
  options: Omit<GTReactVitePluginOptions, 'root'>
) => Plugin | Plugin[];

/**
 * Exposes `GT_PROJECT_ID` to gt-react in client code, and `GT_API_KEY` too
 * while the dev server runs, so development translations hot-reload. Both are
 * read from the environment and Vite's `.env` files. Given options, it also
 * adds `@generaltranslation/compiler`'s Vite plugin with them.
 *
 * @example
 * import { gtReact } from 'gt-react/vite';
 *
 * export default defineConfig({ plugins: [react(), gtReact()] });
 * // or, with the compiler installed:
 * export default defineConfig({ plugins: [react(), gtReact({ compileTimeHash: true })] });
 */
export function gtReact(): Plugin;
export function gtReact(options: GTReactVitePluginOptions): Plugin[];
export function gtReact(options?: GTReactVitePluginOptions): Plugin | Plugin[];
export function gtReact(options?: GTReactVitePluginOptions): Plugin | Plugin[] {
  if (options === undefined) return createEnvPlugin();
  const { root, ...compilerOptions } = options;
  // Loaded only when options are given, so apps without the compiler never load Babel.
  const gtCompiler = loadCompiler(root);
  return [createEnvPlugin(), gtCompiler(compilerOptions)].flat();
}

/** Loads the compiler the app installed, or else the one gt-react can resolve. */
function loadCompiler(root?: string): CompilerVitePlugin {
  const bases = [
    ...new Set([
      ...(root ? [path.join(path.resolve(root), 'package.json')] : []),
      path.join(process.cwd(), 'package.json'),
      import.meta.url,
    ]),
  ];
  let lastError: unknown;
  for (const base of bases) {
    try {
      return createRequire(base)('@generaltranslation/compiler').vite;
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(createCompilerUnresolvedError(lastError));
}

function createEnvPlugin(): Plugin {
  return {
    name: 'gt-react',
    config(config, { command, mode }) {
      // Vite only loads VITE_-prefixed variables for client code, so load the
      // GT_ ones from the envDir Vite would use.
      const root = config.root ? path.resolve(config.root) : process.cwd();
      const envDir =
        (config as InlineConfig).envFile === false || config.envDir === false
          ? false
          : path.resolve(root, config.envDir || '');
      // Vite 6's loadEnv() takes no `false`; without env files only the process has values.
      const env = envDir === false ? process.env : loadEnv(mode, envDir, 'GT_');
      // A build ships to users, and anyone can read a key in a browser bundle.
      const names =
        command === 'serve'
          ? Object.values(credentialEnvNames)
          : [credentialEnvNames.projectId];
      return {
        define: Object.fromEntries(
          names
            .filter((name) => env[name])
            .map((name) => [
              `import.meta.env.${name}`,
              JSON.stringify(env[name]),
            ])
        ),
      };
    },
    configResolved({ envPrefix = 'VITE_' }) {
      if (
        [envPrefix]
          .flat()
          .some((prefix) => credentialEnvNames.apiKey.startsWith(prefix))
      ) {
        throw new Error(apiKeyEnvPrefixError);
      }
    },
  };
}
