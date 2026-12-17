import fs from 'node:fs';
import path from 'node:path';
import { hashText } from '../../../utils/hash.js';

/** Whether extraction read another file, or a type, since the last take. */
let readOtherFiles = false;

/** Whether extraction records what it reads, for the extraction cache. */
let tracing = false;
let normalizeSource: ((file: string, source: string) => string) | undefined;

/** The hashes of the text extraction read of each file since the last take. */
const readHashes = new Map<string, Set<string>>();

/** The specifiers extraction resolved since the last take, by the file they are written in. */
const resolutions = new Map<string, Set<string>>();

/** The files TypeScript resolved imports to since the last take, by the file they are written in. */
const typeImports = new Map<string, Set<string>>();

/** A read recorded while tracing, to record again for a later caller of a memoized read. */
export type RecordedRead =
  | ['hash' | 'resolution' | 'typeImport', string, string]
  | ['types' | 'untracked'];

/** The reads of each memoized read in progress, innermost last. */
const frames: RecordedRead[][] = [];

/** Whether extraction read something since the last take that it cannot record. */
let untracked = false;

/** Whether extraction read types since the last take. */
let readTypes = false;

/** What extraction read since the last take, which the extraction cache keys results by. */
export type FileReads = {
  /** The hashes of the text read of each file: more than one when a file changed while it was read. */
  hashes: Record<string, string[]>;
  /** The specifiers resolved from each file. */
  resolutions: Record<string, string[]>;
  /** The files whose types each file reads, as TypeScript resolves them. */
  typeImports: Record<string, string[]>;
  /** Whether extraction read types, which any file declaring global types can change. */
  types?: true;
  untracked?: true;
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
export function traceReads(
  on: boolean,
  normalize?: typeof normalizeSource
): void {
  tracing = on;
  normalizeSource = normalize;
}

export function isTracingReads(): boolean {
  return tracing;
}

/** Reads a source file that extraction takes messages, functions or values from. */
export function readSourceFile(file: string): string {
  const source = fs.readFileSync(file, 'utf8');
  const text = normalizeSource
    ? normalizeSource(path.resolve(file), source)
    : source;
  noteSourceText(file, text);
  return text;
}

/** Records the text extraction read of `file`, also through TypeScript. */
export function noteSourceText(file: string, text: string): void {
  if (tracing) record(['hash', path.resolve(file), hashText(text)]);
}

/** Records a specifier extraction resolved from `file`. */
export function noteResolution(file: string, specifier: string): void {
  if (tracing) record(['resolution', path.resolve(file), specifier]);
}

/** Records that types read in `file` come from `target`. */
export function noteTypeImport(file: string, target: string): void {
  if (tracing) {
    record(['typeImport', path.resolve(file), path.resolve(target)]);
  }
}

export function noteTypesRead(): void {
  if (tracing) record(['types']);
}

/** Records that extraction read types without knowing which files they come from. */
export function noteUntrackedRead(): void {
  if (tracing) record(['untracked']);
}

/** Gives what `read` gives, with the reads it recorded. */
export function captureReads<T>(read: () => T): {
  value: T;
  reads: RecordedRead[];
} {
  const reads: RecordedRead[] = [];
  if (!tracing) return { value: read(), reads };
  frames.push(reads);
  try {
    return { value: read(), reads };
  } finally {
    frames.pop();
  }
}

/** Records again what a memoized read recorded when it read. */
export function replayReads(reads: readonly RecordedRead[]): void {
  if (tracing) for (const read of reads) record(read);
}

function record(read: RecordedRead): void {
  for (const frame of frames) frame.push(read);
  switch (read[0]) {
    case 'hash':
      return add(readHashes, read[1], read[2]);
    case 'resolution':
      return add(resolutions, read[1], read[2]);
    case 'typeImport':
      return add(typeImports, read[1], read[2]);
    case 'types':
      readTypes = true;
      return;
    case 'untracked':
      untracked = true;
  }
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
  const reads: FileReads = {
    hashes: take(readHashes),
    resolutions: take(resolutions),
    typeImports: take(typeImports),
    ...(readTypes && { types: true as const }),
    ...(untracked && { untracked: true as const }),
  };
  readTypes = false;
  untracked = false;
  return reads;
}
