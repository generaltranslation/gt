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

// Framework plugins can bundle separate copies of this module but share process.env.
const { servers, copies } = ((
  globalThis as {
    __gtViteCredentials?: {
      servers: Map<object, InlineConfig['define']>;
      copies: Map<string, string>;
    };
  }
).__gtViteCredentials ??= { servers: new Map(), copies: new Map() });

function removeCopies() {
  for (const [name, value] of copies) {
    if (process.env[name] === value) delete process.env[name];
    else copies.delete(name);
  }
}

function updateServerCredentials() {
  removeCopies();
  copies.clear();
  // Only a single server can safely supply the fallback for untransformed SSR code.
  if (servers.size !== 1) return;
  const [define] = servers.values();
  for (const name of names) {
    const literal = define?.[`import.meta.env.${name}`];
    if (process.env[name] !== undefined || typeof literal !== 'string')
      continue;
    let value: unknown;
    try {
      value = JSON.parse(literal);
    } catch {
      // Another plugin may have replaced our JSON literal with an expression.
      continue;
    }
    if (typeof value !== 'string' || !value) continue;
    process.env[name] = value;
    copies.set(name, value);
  }
}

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
      // loadEnv prefers process.env, including another server's copies or the old values on restart.
      removeCopies();
      try {
        const env =
          envDir === false ? process.env : loadEnv(mode, envDir, 'GT_');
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
      } finally {
        for (const [name, value] of copies) process.env[name] = value;
      }
    },
    configureServer(server: {
      environments: { client: object };
      config: Pick<InlineConfig, 'define'>;
    }) {
      servers.set(server.environments.client, server.config.define);
      updateServerCredentials();
    },
    closeBundle(this: { environment: object }) {
      if (servers.delete(this.environment)) updateServerCredentials();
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
