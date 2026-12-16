import type { OnSourceEntry } from '../../translation/sourceMetadata.js';
import { Updates } from 'generaltranslation';

import { logger } from '../../console/logger.js';
import { matchFiles } from '../../fs/matchFiles.js';
import { DEFAULT_SRC_PATTERNS } from '../../config/generateSettings.js';
import type {
  ParsingConfigOptions,
  ResolvedGTParsingFlags,
} from '../../types/parsing.js';
import { GTLibrary } from '../../types/libraries.js';
import {
  calculateHashes,
  dedupeUpdates,
  linkDeriveUpdates,
} from '../../extraction/postProcess.js';
import { resetScan, type ScanContext, type ScanResult } from './scanFiles.js';
import type { ExtractionCache } from '../../extraction/cache/extractionCache.js';
import {
  scanFilesInMainThread,
  scanFilesInThreads,
  scanThreads,
} from './scanPool.js';

export async function createInlineUpdates(
  pkg: GTLibrary,
  validate: boolean,
  filePatterns: string[] | undefined,
  parsingFlags: ResolvedGTParsingFlags,
  parsingOptions: ParsingConfigOptions,
  /** Receives each file that could not be parsed: its messages are missing from the updates. */
  skippedFiles: string[],
  cache: ExtractionCache | undefined,
  onSourceEntry: OnSourceEntry | undefined
): Promise<{ updates: Updates; errors: string[]; warnings: string[] }> {
  resetScan();

  // Use the provided app directory or default to the current directory
  const files = matchFiles(process.cwd(), filePatterns || DEFAULT_SRC_PATTERNS);

  // In these modes what a file reached through an import yields depends on which caller reaches it first.
  const needsOneThread =
    parsingFlags.enableAutoJsxInjection ||
    parsingFlags.includeSourceCodeContext;
  // With or without the cache, so that both give the same result.
  const context: ScanContext = {
    pkg,
    validate,
    parsingFlags,
    parsingOptions,
    isolated: !needsOneThread,
    traceReads: !!cache,
  };
  const scan = async (targets: readonly string[]) => {
    const threads = needsOneThread ? 0 : scanThreads(targets.length);
    return threads > 0
      ? await scanFilesInThreads(targets, context, threads)
      : await scanFilesInMainThread(targets, context);
  };
  const results = cache
    ? await cache.extract(files, context, scan)
    : await scan(files);

  const { skippedFiles: skipped, ...scanned } = await collectScanResults(
    results,
    !!cache,
    onSourceEntry,
    pkg
  );
  skippedFiles.push(...skipped);

  return scanned;
}

/**
 * Joins the results of a scan, given in file order, into what one pass over
 * every file gives.
 *
 * A thread remembers the functions it resolved in other files, so it reports
 * what such a function yields once, at its first caller. Several threads each
 * report it. Everything is therefore kept once, at its first place in file
 * order: errors, warnings and skipped files here, updates by hash below.
 */
export async function collectScanResults(
  results: readonly ScanResult[],
  /** The updates already carry their hashes, as the extraction cache gives them. */
  hashed: boolean,
  onSourceEntry: OnSourceEntry | undefined,
  pkg: GTLibrary
): Promise<{
  updates: Updates;
  errors: string[];
  warnings: string[];
  skippedFiles: string[];
}> {
  const updates: Updates = [];
  const errors: Set<string> = new Set();
  const warnings: Set<string> = new Set();
  const skippedFiles: Set<string> = new Set();

  for (const result of results) {
    for (const message of result.parseErrors) logger.error(message);
    for (const update of result.updates) updates.push(update);
    for (const error of result.errors) errors.add(error);
    for (const warning of result.warnings) warnings.add(warning);
    for (const file of result.skippedFiles) skippedFiles.add(file);
  }

  // Post processing steps:
  if (!hashed) await calculateHashes(updates);
  dedupeUpdates(updates, onSourceEntry, pkg);
  linkDeriveUpdates(updates);

  return {
    updates,
    errors: [...errors],
    warnings: [...warnings],
    skippedFiles: [...skippedFiles],
  };
}
