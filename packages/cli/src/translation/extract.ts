import type { Content, DataFormat } from '@generaltranslation/format';
import type { Updates } from 'generaltranslation';
import { stripAnsi } from '../console/logging.js';
import { toPortablePath } from '../extraction/cache/cacheInputs.js';
import { findFilepath } from '../fs/findFilepath.js';
import type { Options, Settings } from '../types/index.js';
import type { InlineLibrary } from '../types/libraries.js';
import { createUpdates } from './parse.js';

/** A message found in the project's source code, with what a translator needs to know about it. */
export type ExtractedEntry = {
  source: Content;
  dataFormat: DataFormat;
  id?: string;
  context?: string;
  maxChars?: number;
  /** The source files that hold the message, relative to the working directory with forward slashes, in sorted order. */
  filePaths?: string[];
};

/** Entries keyed by hash, the keys of the source locale's translation file. */
export type ExtractedEntries = Record<string, ExtractedEntry>;

export type ExtractResult = {
  entries: ExtractedEntries;
  errors: string[];
  warnings: string[];
  /** Source files that could not be parsed, whose messages are missing from `entries`. */
  skippedFiles: string[];
};

/** Resolves the dictionary from an explicit path, else from the usual locations. */
export function resolveDictionaryPath(
  dictionary: string | undefined
): string | undefined {
  return (
    dictionary ||
    findFilepath([
      './dictionary.js',
      './src/dictionary.js',
      './dictionary.json',
      './src/dictionary.json',
      './dictionary.ts',
      './src/dictionary.ts',
    ])
  );
}

export function toExtractedEntries(updates: Updates): ExtractedEntries {
  const entries: ExtractedEntries = {};
  for (const { source, dataFormat, metadata } of updates) {
    if (!metadata.hash) continue;
    const { id, context, maxChars, filePaths } = metadata;
    entries[metadata.hash] = {
      source,
      dataFormat,
      ...(id && { id }),
      ...(context && { context }),
      ...(maxChars != null && { maxChars }),
      // Portable and sorted, so the output is the same on every operating system.
      ...(filePaths?.length && {
        filePaths: filePaths.map((file) => toPortablePath(file)).sort(),
      }),
    };
  }
  return entries;
}

/**
 * Programmatic API for extraction: scans the project as `gt generate` does and returns each message with its metadata, without exiting or writing files.
 */
export async function extract(
  settings: Options & Settings,
  library: InlineLibrary
): Promise<ExtractResult> {
  const skippedFiles: string[] = [];
  // A library call reads and writes no gt-lock.json.
  const { updates, errors, warnings } = await createUpdates(
    settings,
    settings.src,
    resolveDictionaryPath(settings.dictionary),
    library,
    false,
    settings.files.gtJson.parsingFlags,
    settings.parsingOptions,
    skippedFiles
  );
  return {
    entries: toExtractedEntries(updates),
    errors: errors.map(stripAnsi),
    warnings: warnings.map(stripAnsi),
    skippedFiles: [...new Set(skippedFiles)],
  };
}
