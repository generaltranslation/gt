import fs from 'node:fs';
import path from 'node:path';
import {
  findHashTokens,
  findJsxHashes,
} from '@generaltranslation/compiler/internal';
import { SERVER_ONLY_HASHES_PLACEHOLDER } from '../provider/serverOnlyHashesPlaceholder';
import { fillCompiledFile } from './fillCompiledFile';

const [PLACEHOLDER_NAME = ''] = SERVER_ONLY_HASHES_PLACEHOLDER.split('[');

// A bundler can leave a chunk of an earlier build in place, so an already
// filled placeholder is filled again.
const PLACEHOLDER = new RegExp(`${PLACEHOLDER_NAME}\\[[0-9a-f,]*\\]`, 'g');
// A <T> left to hash at runtime, like one holding <Derive>, can match any server <T>.
const RUNTIME_HASHED_T = /[{,]\s*["']?_hash["']?\s*:\s*null\b/;

function findJsFiles(directory: string): string[] {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return findJsFiles(file);
    return /\.[cm]?js$/.test(entry.name) ? [file] : [];
  });
}

/**
 * Writes the <T> hashes in server output that no browser output holds into
 * the placeholders of the compiled server files.
 */
export function fillServerOnlyHashes(distDir: string): void {
  const clientCode = findJsFiles(path.join(distDir, 'static')).map((file) =>
    fs.readFileSync(file, 'utf8')
  );
  const clientHashes = new Set(clientCode.flatMap(findHashTokens));
  const serverOnlyHashes = new Set<string>();
  const placeholderFiles: string[] = [];
  for (const file of findJsFiles(path.join(distDir, 'server'))) {
    const code = fs.readFileSync(file, 'utf8');
    // A msg() made in server code carries its $_hash to a client m(), so only
    // <T> hashes are listed.
    for (const hash of findJsxHashes(code)) {
      if (!clientHashes.has(hash)) serverOnlyHashes.add(hash);
    }
    if (code.includes(PLACEHOLDER_NAME)) placeholderFiles.push(file);
  }

  const hashes =
    clientCode.length && !clientCode.some((code) => RUNTIME_HASHED_T.test(code))
      ? Array.from(serverOnlyHashes).sort()
      : [];
  const filled = `${PLACEHOLDER_NAME}[${hashes.join(',')}]`;
  for (const file of placeholderFiles) {
    fillCompiledFile(distDir, file, [[PLACEHOLDER, filled]]);
  }
}
