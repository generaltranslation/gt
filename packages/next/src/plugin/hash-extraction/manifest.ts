import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { extractHashes, type HashEntry } from './extractHashes';
import { createGtNextPluginDiagnostic } from '../../errors/diagnostics';

function clientChunks(distDir: string, dir: string, files: string[]) {
  for (const entry of readdirSync(join(distDir, dir), {
    withFileTypes: true,
  })) {
    const file = `${dir}/${entry.name}`;
    if (entry.isDirectory()) clientChunks(distDir, file, files);
    else if (entry.isFile() && /\.m?js$/.test(entry.name)) files.push(file);
  }
}

export function writeHashManifest(distDir: string) {
  const files: string[] = [];
  const manifest: Record<string, HashEntry[]> = {};
  clientChunks(distDir, 'static/chunks', files);
  for (const file of files.sort()) {
    try {
      manifest[file] = extractHashes(readFileSync(join(distDir, file), 'utf8'));
    } catch (cause) {
      throw new Error(
        createGtNextPluginDiagnostic({
          severity: 'Error',
          whatHappened: `Could not extract translation hashes from ${file}`,
          fix: 'Check that the client chunk contains valid JavaScript',
        }),
        { cause }
      );
    }
  }
  mkdirSync(join(distDir, 'server'), { recursive: true });
  writeFileSync(
    join(distDir, 'server', 'gt-chunk-hashes.json'),
    JSON.stringify(manifest)
  );
  return manifest;
}
