import type { KnipConfig } from 'knip';

// Knip applies only the most specific matching workspace config, so per-package overrides spread this base.
const packageProject = {
  project: [
    '**!',
    '!**/__fixtures__/**',
    '!**/__tests__/**/fixtures/**',
    // `!…!` patterns apply in production mode only.
    '!**/__tests__/**!',
    '!scripts/**!',
    '!e2e/**!',
  ],
};
// Overrides add the type-test entry only when the package has type tests, since an entry with no matches is a config hint.
const packageWorkspace = {
  ...packageProject,
  entry: ['**/*.type-test.{ts,tsx}'],
};
// A trailing `!` ignores in production mode only; strict mode accepts only required peers for types in built declarations, and this is an optional one.
const reactTypes = '@types/react!';

const config: KnipConfig = {
  ignoreWorkspaces: [
    'benchmarks/**',
    'examples/**',
    'tests/apps/**',
    'tools/**',
  ],
  treatConfigHintsAsErrors: true,
  rules: {
    // Catalog entries are also consumed by the ignored workspaces.
    catalog: 'off',
  },
  workspaces: {
    '.': {
      // Loaded by Knip and run directly from the Blood benchmark guide.
      entry: ['knip.production.ts', 'packages/blood/scripts/bench-packs.mjs'],
      project: ['**', '!tests/seeds/**'],
      // GT runs in the CLI test app. Blood and Clang come from the native toolchain.
      ignoreBinaries: ['gt', 'blood', 'clang'],
      // Pinned at the root to keep one postcss instance across peer-dependency resolutions (#1944).
      ignoreDependencies: ['postcss'],
    },
    // Run from the gt-docs package scripts with node.
    docs: {
      entry: [
        'scripts/*.ts!',
        'scripts/sdk/{generate,check-examples,packages}.ts!',
      ],
    },
    'packages/javascript/*': packageWorkspace,
    'packages/javascript/api': {
      ...packageProject,
      ignoreIssues: { 'src/generated/**': ['files', 'exports', 'types'] },
    },
    'packages/javascript/cli': {
      ...packageProject,
      // Standalone binary entries used by scripts/build-exe.sh and scripts/prepare-binary-release.js.
      entry: ['src/bin/bin-{entry,main}.ts!'],
      // The project's own copy formats the output; the imports by name are the fallback, which only the standalone binary bundles.
      ignoreDependencies: ['prettier!', 'eslint!'],
    },
    'packages/javascript/next': {
      ...packageProject,
      // Turbopack loads the compiled loaders by path.
      entry: ['src/plugin/chunks/loader.ts!', 'src/plugin/evidence/loader.ts!'],
      // Next.js aliases server-only to its own compiled copy in every bundling layer; src/config.ts loads the compiler with require, which only production mode misses.
      ignoreDependencies: [
        'server-only',
        '@generaltranslation/compiler!',
        reactTypes,
      ],
    },
    'packages/javascript/paraglide-js': {
      ...packageProject,
      // Loaded by name: the Vite version-matrix and Paraglide aliases in tests, the pug plugin at runtime.
      ignoreDependencies: [
        'vite5',
        'vite6',
        'vite7',
        'paraglide-js-1',
        '@vue/language-plugin-pug',
      ],
    },
    'packages/javascript/payload': {
      ...packageProject,
      // A documented requirement that the plugin never imports.
      ignoreDependencies: ['@payloadcms/next!', reactTypes],
    },
    'packages/javascript/python-extractor': {
      ...packageProject,
      // tsdown copies its grammar WASM into dist.
      ignoreDependencies: ['tree-sitter-python'],
    },
    'packages/javascript/react': {
      ...packageWorkspace,
      // vite is an optional peer, for the gt-react/vite entry.
      ignoreDependencies: ['vite!', reactTypes],
    },
    'packages/javascript/react-core': {
      ...packageProject,
      ignoreDependencies: [reactTypes],
    },
    'packages/javascript/react-native': {
      ...packageWorkspace,
      // The Babel plugin injects these polyfill imports into the app entry.
      ignoreDependencies: [/^@formatjs\//, reactTypes],
    },
    'packages/javascript/react-core-linter': {
      ...packageProject,
      // Peer dependencies installed for tests; RuleTester loads the parser by name.
      ignoreDependencies: [
        '@typescript-eslint/eslint-plugin',
        '@typescript-eslint/parser',
      ],
    },
    'packages/javascript/rrweb': {
      ...packageProject,
      // Loaded by e2e/harness/index.html.
      entry: ['e2e/harness/*.mjs'],
      // Served by the e2e harness server and imported inside the browser page.
      ignoreUnresolved: ['/rrweb-record/record.js'],
      // The rrweb packages are optional peers, one per entry; tsdown bundles morphdom into dist.
      ignoreDependencies: [
        '@rrweb/record!',
        '@rrweb/replay!',
        'morphdom!',
        reactTypes,
      ],
    },
    'packages/javascript/sanity': {
      ...packageProject,
      // pkg-utils config, the Sanity v2 incompatibility shim referenced by sanity.json, and `sanity exec` scripts.
      entry: ['package.config.mts', 'v2-incompatible.cjs!', 'scripts/*.ts'],
      // Referenced by the package.json `browserslist` field.
      ignoreDependencies: ['@sanity/browserslist-config', reactTypes],
    },
    'packages/javascript/svelte-extractor': {
      ...packageProject,
      // The React parity tests import react-core source by path; the dependency makes Turbo build what that source imports.
      ignoreDependencies: ['@generaltranslation/react-core'],
    },
    'packages/javascript/svelte': {
      ...packageProject,
      entry: ['__tests__/*.types.ts'],
    },
    'packages/javascript/tanstack-start': {
      ...packageProject,
      // The compiler is loaded with createRequire in src/plugin/compiler.ts; vite is an optional peer, for the plugin entry.
      ignoreDependencies: ['@generaltranslation/compiler', 'vite!', reactTypes],
    },
    'packages/javascript/web': {
      ...packageProject,
      // Only the build-time /vite entry needs this optional peer.
      ignoreDependencies: ['vite!'],
    },
    'packages/javascript/vue-extractor': {
      ...packageProject,
      // Tests resolve it and symlink it into fixture projects.
      ignoreDependencies: ['vue'],
    },
  },
};

export default config;
