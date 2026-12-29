import { readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { getRuntimeImports, resolveRelative } from './utils/importGraph';

// Native code never imports the dictionary (compat) machinery, so apps that
// only use native APIs never ship it. Two checks:
// 1. Source: native runtime modules never reach a compat/ module, the compat
//    internal subpaths or the dictionary aliases through relative imports,
//    nor the ICU-string helpers behind gt-i18n/internal/string.
// 2. Built output: bundling everything a native entry exports leaves every
//    compat module out, for both the ESM and the CommonJS builds. CommonJS
//    require() cannot tree-shake, so the CommonJS bundles also prove that the
//    entries native code requires (gt-i18n/internal, react-core's
//    pure/hooks/components) do not load the compat subpaths.

const packageRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const repoRoot = resolve(packageRoot, '../../..');

// ===== Source graph ===== //

const nativeModules = [
  // Public native entries
  'packages/javascript/i18n/src/index.ts',
  'packages/javascript/i18n/src/internal.ts',
  'packages/javascript/node/src/index.ts',
  'packages/javascript/react/src/index.client.ts',
  'packages/javascript/react/src/index.server.ts',
  'packages/javascript/react/src/index.rsc.ts',
  'packages/javascript/react/src/index.types.ts',
  'packages/javascript/react-native/src/index.tsx',
  'packages/javascript/next/src/index.client.ts',
  'packages/javascript/next/src/index.server.ts',
  'packages/javascript/next/src/index.rsc.ts',
  'packages/javascript/next/src/index.types.ts',
  'packages/javascript/next/src/server.ts',
  'packages/javascript/tanstack-start/src/index.client.ts',
  'packages/javascript/tanstack-start/src/index.server.ts',
  // Native internals
  'packages/javascript/i18n/src/i18n-cache/I18nCache.ts',
  'packages/javascript/i18n/src/i18n-cache/singleton-operations.ts',
  'packages/javascript/i18n/src/translation-functions/gt.ts',
  'packages/javascript/i18n/src/translation-functions/messages.ts',
  'packages/javascript/i18n/src/translation-functions/tx.ts',
  'packages/javascript/react-core/src/pure.ts',
  'packages/javascript/react-core/src/hooks.ts',
  'packages/javascript/react-core/src/components.ts',
  'packages/javascript/react-core/src/components-rsc.ts',
  'packages/javascript/react-core/src/i18n-store/I18nStore.ts',
  'packages/javascript/react-core/src/context/context.ts',
  'packages/javascript/react-core/src/context/InternalGTProvider.tsx',
  'packages/javascript/react-core/src/hooks/utils/missing-translation.ts',
  'packages/javascript/react-core/src/hooks/useGT.ts',
  'packages/javascript/react-core/src/hooks/useMessages.ts',
  'packages/javascript/react-core/src/setup/initializeGTSRA.ts',
  'packages/javascript/next/src/setup/initGT.ts',
  'packages/javascript/next/src/setup/initGT.server.ts',
  'packages/javascript/next/src/setup/initGT.client.ts',
  'packages/javascript/next/src/server-dir/buildtime/getGT.ts',
  'packages/javascript/next/src/server-dir/runtime/tx.ts',
  'packages/javascript/tanstack-start/src/internal/_config.ts',
  'packages/javascript/tanstack-start/src/functions/runtime.client.ts',
  'packages/javascript/tanstack-start/src/functions/runtime.server.ts',
];

// The compat internal subpaths, and bundler aliases that resolve to the app's
// dictionary files.
const compatSpecifiers = [
  'gt-i18n/internal/compat',
  '@generaltranslation/react-core/compat',
  'gt-next/internal/_dictionary',
  'gt-next/internal/_load-dictionary',
  'gt-tanstack-start/internal/_compat-config',
];

// compat/ modules and the compat.* entries
const isCompatModule = (file: string) => /[\\/]compat[\\/.]/.test(file);

// The ICU-string helpers that only compat, gt-svelte and gt-vue use
const stringSpecifier = 'gt-i18n/internal/string';
const isStringModule = (file: string) =>
  /[\\/]i18n[\\/]src[\\/]string[\\/]/.test(file);

function findCompatLeaks(): string[] {
  const leaks: string[] = [];
  const parents = new Map<string, string | null>();
  const queue = [...nativeModules];
  for (const file of nativeModules) parents.set(file, null);

  const chainTo = (file: string): string => {
    const chain = [file];
    let current = parents.get(file) ?? null;
    while (current) {
      chain.unshift(current);
      current = parents.get(current) ?? null;
    }
    return chain.join(' -> ');
  };

  while (queue.length > 0) {
    const file = queue.shift()!;
    const code = readFileSync(join(repoRoot, file), 'utf8');
    for (const specifier of getRuntimeImports(code)) {
      if (
        compatSpecifiers.includes(specifier) ||
        specifier === stringSpecifier
      ) {
        leaks.push(`${chainTo(file)} -> ${specifier}`);
        continue;
      }
      if (!specifier.startsWith('.')) continue;
      const resolved = resolveRelative(repoRoot, specifier, file);
      if (!resolved) continue;
      if (isCompatModule(resolved) || isStringModule(resolved)) {
        leaks.push(`${chainTo(file)} -> ${resolved}`);
        continue;
      }
      if (!parents.has(resolved)) {
        parents.set(resolved, file);
        queue.push(resolved);
      }
    }
  }
  return leaks;
}

// ===== Built output ===== //

// Strings that survive minification in the compat modules: singleton keys,
// log prefixes, error names and the dictionary alias specifiers.
const compatMarkers = [
  'dictionaryManager',
  'DictionaryManager',
  'source dictionary entry',
  'DictionarySourceNotFoundError',
  'compatStore',
  'dictionaryContext',
  'Dictionary entry',
  'gt-next/internal/_dictionary',
  'gt-next/internal/_load-dictionary',
];

const external = [
  'react',
  'react/*',
  'react-dom',
  'react-dom/*',
  'next',
  'next/*',
  'server-only',
  // Request-function aliases resolved by the app's bundler.
  'gt-next/internal/*',
  ...builtinModules,
  ...builtinModules.map((name) => `node:${name}`),
];

async function bundle(
  contents: string,
  {
    conditions,
    platform,
    format = 'esm',
  }: {
    conditions: string[];
    platform: 'browser' | 'node';
    format?: 'esm' | 'cjs';
  }
): Promise<{ code: string; inputs: string[] }> {
  const result = await build({
    stdin: { contents, resolveDir: packageRoot, loader: 'js' },
    bundle: true,
    write: false,
    format,
    platform,
    conditions,
    external,
    metafile: true,
    logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const [output] = Object.values(result.metafile.outputs);
  return {
    code: result.outputFiles[0].text,
    // Modules that contribute bytes after tree-shaking
    inputs: Object.entries(output.inputs)
      .filter(([, { bytesInOutput }]) => bytesInOutput > 0)
      .map(([input]) => input),
  };
}

function findMarkers(code: string): string[] {
  return compatMarkers.filter((marker) => code.includes(marker));
}

// Every export of each native entry, so nothing is tree-shaken away by an
// unused import.
const nativeBundles = [
  {
    name: 'gt-react client',
    contents: `export * from 'gt-react';`,
    conditions: ['browser'],
    platform: 'browser' as const,
  },
  {
    name: 'gt-react server',
    contents: `export * from 'gt-react';`,
    conditions: [],
    platform: 'node' as const,
  },
  {
    name: 'gt-react rsc',
    contents: `export * from 'gt-react';`,
    conditions: ['react-server'],
    platform: 'node' as const,
  },
  {
    name: 'gt-next client',
    contents: `export * from 'gt-next';`,
    conditions: ['browser'],
    platform: 'browser' as const,
  },
  {
    name: 'gt-next server',
    contents: `export * from 'gt-next';`,
    conditions: [],
    platform: 'node' as const,
  },
  {
    name: 'gt-next rsc',
    contents: `export * from 'gt-next'; export * from 'gt-next/server';`,
    conditions: ['react-server'],
    platform: 'node' as const,
  },
  {
    name: 'gt-react client (CommonJS)',
    contents: `module.exports = require('gt-react');`,
    conditions: ['browser'],
    platform: 'browser' as const,
    format: 'cjs' as const,
  },
  {
    name: 'gt-react server (CommonJS)',
    contents: `module.exports = require('gt-react');`,
    conditions: [],
    platform: 'node' as const,
    format: 'cjs' as const,
  },
  {
    name: 'gt-react rsc (CommonJS)',
    contents: `module.exports = require('gt-react');`,
    conditions: ['react-server'],
    platform: 'node' as const,
    format: 'cjs' as const,
  },
  // The files `pnpm size` measures for gt-next
  {
    name: 'gt-next dist/index.client.js',
    contents: `module.exports = require('./dist/index.client.js');`,
    conditions: ['browser'],
    platform: 'browser' as const,
    format: 'cjs' as const,
  },
  {
    name: 'gt-next dist/index.server.js',
    contents: `module.exports = require('./dist/index.server.js');`,
    conditions: [],
    platform: 'node' as const,
    format: 'cjs' as const,
  },
  {
    name: 'gt-next dist/index.rsc.js',
    contents: `module.exports = { ...require('./dist/index.rsc.js'), ...require('./dist/server.js') };`,
    conditions: ['react-server'],
    platform: 'node' as const,
    format: 'cjs' as const,
  },
];

it('only includes the self-loading provider for the public GTProvider in browser ESM bundles', async () => {
  const browser = { conditions: ['browser'], platform: 'browser' as const };
  const app = await bundle(
    `export { Client_GTProvider } from './dist/utils/client-boundary.mjs';
     export { useGT } from 'gt-next';`,
    browser
  );
  const pages = await bundle(`export { GTProvider } from 'gt-next';`, browser);
  const selfLoading = expect.stringMatching(/\/SelfLoadingGTProvider\.mjs$/);
  expect(pages.inputs).toContainEqual(selfLoading);
  expect(app.inputs).not.toContainEqual(selfLoading);
});

describe('gt compat leak enforcement', () => {
  it('native runtime modules never reach compat or ICU-string modules', () => {
    const leaks = findCompatLeaks();
    expect(leaks, leaks.join('\n')).toEqual([]);
  });

  it.each(nativeBundles)(
    '$name native-only bundle excludes compat modules',
    async ({ contents, conditions, platform, format }) => {
      const { code, inputs } = await bundle(contents, {
        conditions,
        platform,
        format,
      });

      expect(findMarkers(code)).toEqual([]);
      expect(inputs.filter(isCompatModule)).toEqual([]);
    }
  );

  it('the markers detect compat modules when they are imported', async () => {
    const { code, inputs } = await bundle(
      `export { GTProvider, useTranslations } from 'gt-react/compat';`,
      {
        conditions: ['browser'],
        platform: 'browser',
      }
    );

    expect(inputs.some(isCompatModule)).toBe(true);
    expect(findMarkers(code)).toEqual(
      expect.arrayContaining([
        'dictionaryManager',
        'compatStore',
        'dictionaryContext',
        'Dictionary entry',
      ])
    );
  });

  it('gt-next/compat brings the dictionary aliases into the RSC bundle', async () => {
    const { code } = await bundle(
      `export * from 'gt-next/compat'; export * from 'gt-next/compat/server';`,
      { conditions: ['react-server'], platform: 'node' }
    );

    expect(findMarkers(code)).toEqual(
      expect.arrayContaining([
        'dictionaryManager',
        'gt-next/internal/_dictionary',
        'gt-next/internal/_load-dictionary',
      ])
    );
  });
});
