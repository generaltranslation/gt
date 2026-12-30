import { defineConfig } from 'tsdown';
import {
  createEsmDeclarationStubsPlugin,
  createRemoveRuntimeArtifactsHook,
  createTsdownUnbundleConfig,
  createUseClientBoundaryPlugin,
  defaultUnbundleEntries,
  withPackageChecks,
} from '../../tsdown.preset.mts';

// The import condition of each typed export gets a .d.mts stub.
const esmDeclarationStubsPlugin = createEsmDeclarationStubsPlugin(
  [
    'index.types',
    'index.rsc',
    'compat.types',
    'compat.rsc',
    'compat/server',
    'config',
    'experimental/chunks',
    'experimental/config',
    'experimental/evidence',
    'internal/_join',
    'internal/_auto',
    'internal/_auto.rsc',
    'server',
    'middleware',
    'link',
    'internal/_dictionary',
    'internal/_load-translations',
    'internal/_load-dictionary',
    'internal/_getLocale',
  ],
  {
    // `export *` skips default, and re-exporting the CJS module's default would
    // type it as the CJS namespace, so re-export the Link binding itself.
    link: "export * from './link.js';\nexport { Link as default } from './link/Link.js';\n",
  }
);

export default defineConfig(
  withPackageChecks([
    {
      ...createTsdownUnbundleConfig({
        format: 'cjs',
        cjsDefault: false,
        dts: true,
        outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
        plugins: [
          createUseClientBoundaryPlugin({
            name: 'gt-next:use-client-boundaries',
            outputExtension: '.js',
          }),
        ],
      }),
      // src/index.types.ts and src/compat.types.ts only back the exports map's
      // "types" conditions; their declarations ship, but their runtime modules
      // are unreachable.
      onSuccess: createRemoveRuntimeArtifactsHook(process.cwd(), 'dist', [
        'index.types.js',
        'index.types.js.map',
        'compat.types.js',
        'compat.types.js.map',
      ]),
    },
    {
      ...createTsdownUnbundleConfig({
        format: 'esm',
        // The CommonJS-only loaders would otherwise add initialization wrappers to browser imports.
        entry: [
          ...defaultUnbundleEntries,
          '!src/plugin/chunks/loader.ts',
          '!src/plugin/chunks/segmentLoader.ts',
          '!src/plugin/evidence/loader.ts',
        ],
        clean: false,
        outExtensions: () => ({ js: '.mjs', dts: '.d.ts' }),
        // Server-only modules use require() for lazy loading. Don't emit rolldown's
        // `createRequire`-from-`node:module` shim: it's statically reachable from
        // client init code and breaks client bundlers (Turbopack "node:module"
        // external; webpack UnhandledSchemeError). Next provides `require` for the
        // guarded, server-only call sites in every bundling context that runs them.
        outputOptions: { polyfillRequire: false },
        plugins: [
          createUseClientBoundaryPlugin({
            name: 'gt-next:use-client-boundaries',
            outputExtension: '.mjs',
          }),
          esmDeclarationStubsPlugin,
        ],
      }),
      onSuccess: createRemoveRuntimeArtifactsHook(process.cwd(), 'dist', [
        'index.types.mjs',
        'index.types.mjs.map',
        'compat.types.mjs',
        'compat.types.mjs.map',
      ]),
    },
  ])
);
