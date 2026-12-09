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
      // Loaded with `knip --config`.
      entry: ['knip.production.ts'],
      project: ['**', '!tests/seeds/**'],
      // CI runs it from the ignored tests/apps/cli-test-app workspace.
      ignoreBinaries: ['gt'],
      // Pinned at the root to keep one postcss instance across peer-dependency resolutions (#1944).
      ignoreDependencies: ['postcss'],
    },
    'packages/*': packageWorkspace,
    'packages/api': {
      ...packageProject,
      ignoreIssues: { 'src/generated/**': ['files', 'exports', 'types'] },
    },
    'packages/cli': {
      ...packageProject,
      // Standalone binary entries used by scripts/build-exe.sh and scripts/prepare-binary-release.js.
      entry: ['src/bin/bin-{entry,main}.ts!'],
    },
    'packages/next': {
      ...packageProject,
      // Next.js aliases server-only to its own compiled copy in every bundling layer; src/config.ts loads the compiler with require, which only production mode misses.
      ignoreDependencies: ['server-only', '@generaltranslation/compiler!'],
    },
    'packages/paraglide-js': {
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
    'packages/python-extractor': {
      ...packageProject,
      // tsdown copies its grammar WASM into dist.
      ignoreDependencies: ['tree-sitter-python'],
    },
    'packages/react-native': {
      ...packageWorkspace,
      // The Babel plugin injects these polyfill imports into the app entry.
      ignoreDependencies: [/^@formatjs\//],
    },
    'packages/react-core-linter': {
      ...packageProject,
      // Peer dependencies installed for tests; RuleTester loads the parser by name.
      ignoreDependencies: [
        '@typescript-eslint/eslint-plugin',
        '@typescript-eslint/parser',
      ],
    },
    'packages/rrweb': {
      ...packageProject,
      // Loaded by e2e/harness/index.html.
      entry: ['e2e/harness/*.mjs'],
      // Served by the e2e harness server and imported inside the browser page.
      ignoreUnresolved: ['/rrweb-record/record.js'],
    },
    'packages/sanity': {
      ...packageProject,
      // pkg-utils config, the Sanity v2 incompatibility shim referenced by sanity.json, and `sanity exec` scripts.
      entry: ['package.config.mts', 'v2-incompatible.cjs!', 'scripts/*.ts'],
      // Referenced by the package.json `browserslist` field.
      ignoreDependencies: ['@sanity/browserslist-config'],
    },
    'packages/svelte-extractor': {
      ...packageProject,
      // The React parity tests import react-core source by path; the dependency makes Turbo build what that source imports.
      ignoreDependencies: ['@generaltranslation/react-core'],
    },
    'packages/svelte': {
      ...packageProject,
      entry: ['__tests__/*.types.ts'],
    },
    'packages/tanstack-start': {
      ...packageProject,
      // Loaded with createRequire in src/plugin/compiler.ts.
      ignoreDependencies: ['@generaltranslation/compiler'],
    },
    'packages/vue-extractor': {
      ...packageProject,
      // Tests resolve it and symlink it into fixture projects.
      ignoreDependencies: ['vue'],
    },
  },
};

export default config;
