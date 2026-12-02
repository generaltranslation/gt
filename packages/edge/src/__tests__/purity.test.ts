import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const packageRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const distDir = path.join(packageRoot, 'dist');

const IMPORT_PATTERN =
  /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

const NODE_BUILTIN_PATTERN =
  /^(?:node:|fs|path|http|http2|https|stream|crypto|url|buffer|os|net|tls|zlib|util|events|process|worker_threads)(?:\/|$)/;

function collectReachableModules(entryFile: string): {
  files: string[];
  externalSpecifiers: string[];
} {
  const visited = new Set<string>();
  const externalSpecifiers: string[] = [];
  const queue = [entryFile];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);

    const code = readFileSync(current, 'utf8');
    IMPORT_PATTERN.lastIndex = 0;
    let match = IMPORT_PATTERN.exec(code);
    while (match) {
      const specifier = match[1] ?? match[2];
      if (specifier) {
        if (specifier.startsWith('.')) {
          const resolved = path.resolve(path.dirname(current), specifier);
          const target = existsSync(resolved) ? resolved : `${resolved}.js`;
          if (existsSync(target)) queue.push(target);
        } else {
          externalSpecifiers.push(specifier);
        }
      }
      match = IMPORT_PATTERN.exec(code);
    }
  }

  return { files: [...visited], externalSpecifiers };
}

describe('gt-edge built dist runtime purity', () => {
  const pureEntries = [
    'index.js',
    'core.js',
    'sourcemaps.js',
    'cloudflare.js',
    'tanstack-start.js',
    'astro.js',
  ] as const;

  for (const entry of pureEntries) {
    it(`dist/${entry} and all transitive local modules contain zero node:* or external imports`, async () => {
      const entryPath = path.join(distDir, entry);
      expect(existsSync(entryPath)).toBe(true);

      const { files, externalSpecifiers } = collectReachableModules(entryPath);
      expect(files.length).toBeGreaterThan(0);
      expect(
        externalSpecifiers.filter((specifier) =>
          NODE_BUILTIN_PATTERN.test(specifier)
        )
      ).toEqual([]);
      expect(externalSpecifiers).toEqual([]);

      const mod = await import(pathToFileURL(entryPath).href);
      expect(Object.keys(mod).length).toBeGreaterThan(0);
    });
  }

  it('package.json declares zero runtime dependencies', () => {
    const manifest = JSON.parse(
      readFileSync(path.join(packageRoot, 'package.json'), 'utf8')
    ) as { dependencies?: Record<string, string> };
    expect(Object.keys(manifest.dependencies ?? {})).toEqual([]);
  });
});
