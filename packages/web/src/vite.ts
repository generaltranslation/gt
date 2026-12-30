import path from 'node:path';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { credentialEnvNames } from 'generaltranslation/internal';
import { loadEnv, type ConfigEnv, type InlineConfig } from 'vite';

const createApiKeyEnvPrefixError = (source: string, pluginName: string) =>
  createDiagnosticMessage({
    source,
    severity: 'Error',
    whatHappened: "Vite's envPrefix matches GT_API_KEY",
    why: 'Vite inlines every variable that matches envPrefix into client code, including production builds, where anyone can read it',
    fix: `Remove the prefix that matches GT_ from envPrefix in your Vite config. ${pluginName}() already passes GT_PROJECT_ID to client code, and GT_API_KEY only while the dev server runs`,
  });

const names = Object.values(credentialEnvNames);

/**
 * A Vite plugin that exposes `GT_PROJECT_ID` to client code, and `GT_API_KEY`
 * too while the dev server runs, so development translations hot-reload. Both
 * are read from the environment and Vite's `.env` files.
 *
 * @param source - The framework package, named in diagnostics.
 * @param pluginName - The public plugin function, named in diagnostics.
 */
export function createCredentialsPlugin(source: string, pluginName: string) {
  return {
    name: source,
    config(
      config: Pick<InlineConfig, 'root' | 'envDir' | 'envFile'>,
      { command, mode, isPreview }: ConfigEnv
    ) {
      if (isPreview) return;
      // Vite only loads VITE_-prefixed variables for client code, so load the
      // GT_ ones from the envDir Vite would use.
      const root = config.root ? path.resolve(config.root) : process.cwd();
      const envDir =
        config.envFile === false || config.envDir === false
          ? false
          : path.resolve(root, config.envDir || '');
      const env = envDir === false ? process.env : loadEnv(mode, envDir, 'GT_');
      const serve = command === 'serve';
      const define: Record<string, string> = {};
      for (const name of serve ? names : [credentialEnvNames.projectId]) {
        if (env[name])
          define[`import.meta.env.${name}`] = JSON.stringify(env[name]);
      }
      return {
        define,
        // SSR must transform the environment reader too, not just the framework importing it.
        ssr: { noExternal: [source, '@generaltranslation/web'] },
      };
    },
    configResolved({ envPrefix = 'VITE_' }: Pick<InlineConfig, 'envPrefix'>) {
      if (
        [envPrefix]
          .flat()
          .some((prefix) => credentialEnvNames.apiKey.startsWith(prefix))
      ) {
        throw new Error(createApiKeyEnvPrefixError(source, pluginName));
      }
    },
  };
}
