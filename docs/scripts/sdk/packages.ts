import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const packages = [
  'api',
  'core',
  'format',
  'icu',
  'i18n',
  'web',
  'node',
  'react',
  'react-native',
  'next',
  'tanstack-start',
  'vue',
  'svelte',
  'rrweb',
  'payload',
  'sanity',
  'paraglide-js',
  'compiler',
].map((dir) => {
  const root = resolve(
    import.meta.dirname,
    '../../../packages/javascript',
    dir
  );
  const pkg: {
    name: string;
    version: string;
    exports: Record<string, unknown>;
  } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  assert(
    pkg.version.startsWith('12.'),
    `Do not check v12 docs against ${pkg.name}@${pkg.version}`
  );
  return { root, name: pkg.name, exports: Object.keys(pkg.exports) };
});

export const sdkCompilerOptions: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: true,
  skipLibCheck: true,
  noEmit: true,
};

// Resolve literal defaults without exposing the internal entry points to MDX or examples.
const defaultSources = new Set([
  '@generaltranslation/web/cookies',
  '@generaltranslation/format/internal',
  'generaltranslation/internal',
]);

export function sdkEntries(defaultsOnly = false) {
  const entries = new Map<string, string>();
  for (const pkg of packages) {
    for (const key of pkg.exports) {
      const specifier = pkg.name + key.slice(1);
      if (
        defaultsOnly
          ? !defaultSources.has(specifier)
          : pkg.name === '@generaltranslation/web' ||
            key.split('/').includes('internal') ||
            key.endsWith('.json')
      )
        continue;
      // Self-resolution honors the package's public conditions without guessing declaration filenames.
      const { resolvedModule } = ts.resolveModuleName(
        specifier,
        resolve(pkg.root, 'consumer.mts'),
        sdkCompilerOptions,
        ts.sys,
        undefined,
        undefined,
        ts.ModuleKind.ESNext
      );
      const path = resolvedModule?.resolvedFileName;
      assert(
        path && /\.d\.[cm]?ts$/.test(path),
        `Missing declaration for ${specifier}. Run pnpm build:sdk-docs.`
      );
      entries.set(specifier, path);
    }
  }
  return entries;
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  const pnpm = process.env.npm_execpath ?? 'pnpm';
  // Next's Rust plugin is not needed to emit declarations.
  const filters = packages.map(
    ({ name }) => `--filter=${name === 'gt-next' ? 'gt-next^...' : name}`
  );
  const run = (args: string[]) => {
    // Corepack supplies a JS entry point; standalone pnpm is an executable.
    if (/\.[cm]?js$/.test(pnpm))
      execFileSync(process.execPath, [pnpm, ...args], { stdio: 'inherit' });
    else execFileSync(pnpm, args, { stdio: 'inherit' });
  };
  run([
    'exec',
    'turbo',
    'run',
    'build',
    ...filters,
    '--output-logs=errors-only',
  ]);
  // A JS-only rebuild cannot replace the WASM plugins from a full Next build.
  run(['--filter', 'gt-next', 'build:no-swc-plugin', '--no-clean']);
}
