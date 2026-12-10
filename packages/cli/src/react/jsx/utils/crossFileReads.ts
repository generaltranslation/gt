import fs from 'node:fs';
import path from 'node:path';
import { hashText } from '../../../utils/hash.js';

/** Whether extraction read another file, or a type, since the last take. */
let readOtherFiles = false;

/** Whether extraction records what it reads, for the extraction cache. */
let tracing = false;

/** The hashes of the text extraction read of each file since the last take. */
const readHashes = new Map<string, Set<string>>();

/** The specifiers extraction resolved since the last take, by the file they are written in. */
const resolutions = new Map<string, Set<string>>();

/** What extraction read since the last take, which the extraction cache keys results by. */
export type FileReads = {
  /** The hashes of the text read of each file: more than one when a file changed while it was read. */
  hashes: Record<string, string[]>;
  /** The specifiers resolved from each file. */
  resolutions: Record<string, string[]>;
};

export function noteCrossFileRead(): void {
  readOtherFiles = true;
}

/** Whether extraction read another file or a type since the last call. */
export function takeCrossFileRead(): boolean {
  const read = readOtherFiles;
  readOtherFiles = false;
  return read;
}

/** Makes extraction record what it reads, which takeFileReads() gives. */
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
  if (tracing) add(readHashes, path.resolve(file), hashText(text));
}

/** Records a specifier extraction resolved from `file`. */
export function noteResolution(file: string, specifier: string): void {
  if (tracing) add(resolutions, path.resolve(file), specifier);
}

function add(map: Map<string, Set<string>>, key: string, value: string) {
  const values = map.get(key) ?? new Set();
  values.add(value);
  map.set(key, values);
}

/** What extraction read since the last call. */
export function takeFileReads(): FileReads {
  const take = (map: Map<string, Set<string>>) => {
    const taken = Object.fromEntries(
      [...map].map(([key, values]) => [key, [...values]])
    );
    map.clear();
    return taken;
  };
  return { hashes: take(readHashes), resolutions: take(resolutions) };
}
