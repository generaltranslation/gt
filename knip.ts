import type { KnipConfig } from 'knip';

// Knip applies only the most specific matching workspace config, so per-package overrides spread this base.
const packageProject = {
  project: ['**!', '!**/__fixtures__/**', '!**/__tests__/**/fixtures/**'],
};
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
    // Existing findings; raise each type to error once it reaches zero.
    files: 'warn',
    dependencies: 'warn',
    devDependencies: 'warn',
    unlisted: 'warn',
    exports: 'warn',
    types: 'warn',
  },
  workspaces: {
    '.': {
      project: ['**!', '!tests/seeds/**'],
      // CI runs it from the ignored tests/apps/cli-test-app workspace.
      ignoreBinaries: ['gt'],
    },
    'packages/*': packageWorkspace,
    'packages/api': {
      ...packageProject,
      ignore: ['src/generated/**'],
    },
    'packages/cli': {
      ...packageProject,
      // Standalone binary entries used by scripts/build-exe.sh and scripts/prepare-binary-release.js.
      entry: ['src/bin/bin-{entry,main}.ts!'],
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
    'packages/react-native': {
      ...packageWorkspace,
      // The Babel plugin injects these polyfill imports into the app entry.
      ignoreDependencies: ['@formatjs/*'],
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
    },
    'packages/svelte': {
      ...packageProject,
      entry: ['__tests__/*.types.ts'],
    },
  },
};

export default config;
