import { readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { getRuntimeImports, resolveRelative } from './utils/importGraph';

// Middleware only routes requests and inspects locales/cookies, so it must
// never pull in the i18n runtime, translation API client, or ICU engine.
const packageRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const repoRoot = resolve(packageRoot, '../..');

const forbiddenSpecifiers = new Set([
  'gt-i18n',
  'gt-i18n/internal',
  'generaltranslation',
  'generaltranslation/runtime',
  'generaltranslation/api',
  '@generaltranslation/api',
  '@generaltranslation/api/internal',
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
  /[\\/]packages[\\/]api[\\/]/,
  /[\\/]packages[\\/]icu[\\/]/,
  /[\\/]packages[\\/]core[\\/]dist[\\/]runtime\./,
  /[\\/]packages[\\/]i18n[\\/]dist[\\/]internal\./,
];

describe('gt-next/middleware bundle isolation', () => {
  it('source graph never imports gt-i18n/internal, runtime translation, or API client', () => {
    const leaks = findSourceLeaks('packages/next/src/middleware.ts');
    expect(leaks, leaks.join('\n')).toEqual([]);
  });

  it.each([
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
    '$name excludes runtime translation, API, and ICU modules',
    async ({ contents, format }) => {
      const result = await build({
        stdin: { contents, resolveDir: packageRoot, loader: 'js' },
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
        .map(([input]) => input);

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
