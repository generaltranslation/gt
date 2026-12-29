import { existsSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { getRuntimeImports, resolveRelative } from './utils/importGraph';

// Middleware only routes requests and reads locales and cookies, so it must
// never pull in the i18n runtime or the translation API client.
const packageRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const repoRoot = resolve(packageRoot, '../../..');

const forbiddenSpecifiers = new Set([
  '@generaltranslation/web/client',
  'gt-i18n',
  'gt-i18n/internal',
  'generaltranslation',
  'generaltranslation/runtime',
  'generaltranslation/api',
  '@generaltranslation/api',
  '@generaltranslation/api/internal/runtime',
  '@generaltranslation/icu',
]);

function findSourceLeaks(entry: string): string[] {
  const leaks: string[] = [];
  const parents = new Map<string, string | null>([[entry, null]]);
  const queue = [entry];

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
      if (forbiddenSpecifiers.has(specifier)) {
        leaks.push(`${chainTo(file)} -> ${specifier}`);
        continue;
      }
      if (!specifier.startsWith('.')) continue;
      const resolved = resolveRelative(repoRoot, specifier, file);
      if (resolved && !parents.has(resolved)) {
        parents.set(resolved, file);
        queue.push(resolved);
      }
    }
  }
  return leaks;
}

const external = [
  'next',
  'next/*',
  'server-only',
  ...builtinModules,
  ...builtinModules.map((name) => `node:${name}`),
];

const forbiddenInputPatterns = [
  /[\\/]packages[\\/]javascript[\\/]api[\\/]/,
  /[\\/]packages[\\/]javascript[\\/]web[\\/]dist[\\/](?:client\.|utils[\\/]browserCookies\.)/,
  /[\\/]packages[\\/]javascript[\\/]core[\\/]dist[\\/]runtime\./,
  /[\\/]packages[\\/]javascript[\\/]i18n[\\/]dist[\\/]internal\./,
];
// A module the middleware does bundle, which shows the patterns above can match what esbuild reports.
const expectedInputPattern =
  /[\\/]packages[\\/]javascript[\\/]format[\\/]dist[\\/]/;

// `pnpm test:js` runs without a build, like the built-file cases next to this file.
const distIt = existsSync(join(packageRoot, 'dist/middleware.mjs'))
  ? it
  : it.skip;

describe('gt-next/middleware bundle isolation', () => {
  it('source graph never imports gt-i18n/internal, runtime translation, or API client', () => {
    const leaks = findSourceLeaks('packages/javascript/next/src/middleware.ts');
    expect(leaks, leaks.join('\n')).toEqual([]);
  });

  distIt.each([
    {
      name: 'ESM (dist/middleware.mjs)',
      contents: `export * from './dist/middleware.mjs';`,
      format: 'esm' as const,
    },
    {
      name: 'CommonJS (dist/middleware.js)',
      contents: `module.exports = require('./dist/middleware.js');`,
      format: 'cjs' as const,
    },
  ])(
    '$name excludes runtime translation and the API client',
    async ({ contents, format }) => {
      const result = await build({
        stdin: { contents, resolveDir: packageRoot, loader: 'js' },
        absWorkingDir: packageRoot,
        bundle: true,
        write: false,
        format,
        platform: 'node',
        external,
        metafile: true,
        logLevel: 'silent',
        define: { 'process.env.NODE_ENV': '"production"' },
      });

      const [output] = Object.values(result.metafile.outputs);
      const inputs = Object.entries(output.inputs)
        .filter(([, { bytesInOutput }]) => bytesInOutput > 0)
        // esbuild names an input relative to its working directory.
        .map(([input]) => resolve(packageRoot, input));
      expect(inputs.some((input) => expectedInputPattern.test(input))).toBe(
        true
      );

      const leakedInputs = inputs.filter((input) =>
        forbiddenInputPatterns.some((pattern) => pattern.test(input))
      );
      expect(leakedInputs).toEqual([]);

      const code = result.outputFiles[0].text;
      expect(code).not.toContain('Last-Event-ID');
      expect(code).not.toContain('GTRuntime');
    }
  );
});
