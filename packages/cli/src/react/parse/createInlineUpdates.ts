import { Updates } from '../../types/index.js';

import { logger } from '../../console/logger.js';
import { matchFiles } from '../../fs/matchFiles.js';
import { DEFAULT_SRC_PATTERNS } from '../../config/generateSettings.js';
import type {
  ParsingConfigOptions,
  GTParsingFlags,
} from '../../types/parsing.js';
import { GTLibrary } from '../../types/libraries.js';
import {
  calculateHashes,
  dedupeUpdates,
  linkDeriveUpdates,
} from '../../extraction/postProcess.js';
import { warnDeprecatedTSugarPropsSync } from '../../console/index.js';
import { type ScanContext, type ScanResult } from './scanFiles.js';
import {
  scanFilesInMainThread,
  scanFilesInThreads,
  scanThreads,
} from './scanPool.js';

export async function createInlineUpdates(
  pkg: GTLibrary,
  validate: boolean,
  filePatterns: string[] | undefined,
  parsingFlags: GTParsingFlags,
  parsingOptions: ParsingConfigOptions
): Promise<{ updates: Updates; errors: string[]; warnings: string[] }> {
  // Use the provided app directory or default to the current directory
  const files = matchFiles(process.cwd(), filePatterns || DEFAULT_SRC_PATTERNS);

  const context: ScanContext = { pkg, parsingFlags, parsingOptions };
  // In these modes what a file reached through an import yields depends on which caller reaches it first.
  const needsOneThread =
    parsingFlags.enableAutoJsxInjection ||
    parsingFlags.includeSourceCodeContext;
  const threads = needsOneThread ? 0 : scanThreads(files.length);
  const results =
    threads > 0
      ? await scanFilesInThreads(files, context, threads)
      : await scanFilesInMainThread(files, context);

  return collectScanResults(results);
}

/**
 * Joins the results of a scan, given in file order, into what one pass over
 * every file gives.
 *
 * A thread remembers the functions it resolved in other files, so it reports
 * what such a function yields once, at its first caller. Several threads each
 * report it. Everything is therefore kept once, at its first place in file
 * order: errors, warnings and locations here, updates by hash below.
 */
export async function collectScanResults(
  results: readonly ScanResult[]
): Promise<{ updates: Updates; errors: string[]; warnings: string[] }> {
  const updates: Updates = [];
  const errors: Set<string> = new Set();
  const warnings: Set<string> = new Set();
  const sugarPropLocations: Set<string> = new Set();

  for (const result of results) {
    for (const message of result.parseErrors) logger.error(message);
    for (const update of result.updates) updates.push(update);
    for (const error of result.errors) errors.add(error);
    for (const warning of result.warnings) warnings.add(warning);
    for (const location of result.sugarPropLocations) {
      sugarPropLocations.add(location);
    }
  }

  // Warn once per scan about deprecated $-prefixed <T> props
  if (sugarPropLocations.size > 0) {
    warnings.add(warnDeprecatedTSugarPropsSync([...sugarPropLocations]));
  }

  // Post processing steps:
  await calculateHashes(updates);
  dedupeUpdates(updates);
  linkDeriveUpdates(updates);

  return { updates, errors: [...errors], warnings: [...warnings] };
}

export { dedupeUpdates as _test_dedupeUpdates };
