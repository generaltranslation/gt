import fs from 'node:fs';
import path from 'node:path';
import { hashText } from '../../../utils/hash.js';

/** Whether extraction read another file, or a type, since the last take. */
let readOtherFiles = false;

/** Whether extraction records what it reads, for the extraction cache. */
let tracing = false;

/** The hashes of the text extraction read of each file since the last take. */
const readHashes = new Map<string, Set<string>>();

export function noteCrossFileRead(): void {
  readOtherFiles = true;
}

/** Whether extraction read another file or a type since the last call. */
export function takeCrossFileRead(): boolean {
  const read = readOtherFiles;
  readOtherFiles = false;
  return read;
}

/** Makes extraction record the hash of each file it reads, which takeReadHashes() gives. */
export function traceReads(on: boolean): void {
  tracing = on;
}

export function isTracingReads(): boolean {
  return tracing;
}

/** Reads a source file that extraction takes messages, functions or values from. */
export function readSourceFile(file: string): string {
  const text = fs.readFileSync(file, 'utf8');
  noteSourceText(file, text);
  return text;
}

/** Records the text extraction read of `file`, also through TypeScript. */
export function noteSourceText(file: string, text: string): void {
  if (!tracing) return;
  const key = path.resolve(file);
  const hashes = readHashes.get(key) ?? new Set();
  hashes.add(hashText(text));
  readHashes.set(key, hashes);
}

/** The hashes of what extraction read since the last call, by file: more than one when a file changed while it was read. */
export function takeReadHashes(): Record<string, string[]> {
  const taken = Object.fromEntries(
    [...readHashes].map(([file, hashes]) => [file, [...hashes]])
  );
  readHashes.clear();
  return taken;
}
