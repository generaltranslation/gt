import { stripVTControlCharacters } from 'node:util';
import type { GTParsingFlags, Updates } from 'generaltranslation';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import {
  DEFAULT_CONDITION_NAMES,
  DEFAULT_SRC_PATTERNS,
  GT_PARSING_FLAGS_DEFAULT,
} from '../config/defaults.js';
import { matchFiles } from '../fs/matchFiles.js';
import { resetScan, scanFiles } from '../react/parse/scanFiles.js';
import { NODE_LIBRARIES, REACT_LIBRARIES } from '../types/libraries.js';
import { toLockPath as projectPath } from './cache/cacheInputs.js';
import { hashUpdate } from './postProcess.js';

const libraries = [...REACT_LIBRARIES, ...NODE_LIBRARIES] as const;

export type ExtractOptions = {
  library: (typeof libraries)[number];
  src?: string[];
  parsingFlags?: Pick<GTParsingFlags, 'autoderive' | 'enableAutoJsxInjection'>;
  conditionNames?: string[];
};

function toEntry(update: Updates[number]) {
  const { metadata, ...content } = update;
  const { id, context, maxChars, filePaths } = metadata;
  return {
    ...content,
    hash: hashUpdate(update),
    ...(id !== undefined && { id }),
    ...(context !== undefined && { context }),
    ...(maxChars !== undefined && { maxChars }),
    filePaths: (filePaths ?? []).map(projectPath),
  };
}

export type ExtractedEntry = ReturnType<typeof toEntry>;

// The scanner stores followed helpers and TypeScript programs in module-level caches.
let pending = Promise.resolve();

export function queueScan<T>(scan: () => Promise<T>): Promise<T> {
  const cwd = process.cwd();
  const checkDirectory = () => {
    if (process.cwd() !== cwd) {
      throw new Error(
        createDiagnosticMessage({
          source: 'gt',
          whatHappened: 'The working directory changed during a source scan',
          fix: 'Wait for the scan to finish before changing directories',
        })
      );
    }
  };
  const result = pending.then(async () => {
    checkDirectory();
    const value = await scan();
    checkDirectory();
    return value;
  });
  pending = result.then(resetScan, resetScan);
  return result;
}

/** Reads inline JS and TS messages from the working directory before equal hashes are merged. */
export function extract(options: ExtractOptions): Promise<{
  entries: ExtractedEntry[];
  errors: string[];
  warnings: string[];
  skippedFiles: string[];
}> {
  return queueScan(() => scan(options));
}

async function scan({
  library,
  src = DEFAULT_SRC_PATTERNS,
  parsingFlags,
  conditionNames = DEFAULT_CONDITION_NAMES,
}: ExtractOptions) {
  if (!libraries.includes(library)) {
    throw new TypeError(
      createDiagnosticMessage({
        source: 'gt',
        whatHappened: 'The library passed to extract is unsupported',
        fix: 'Choose one of the supported inline libraries',
        details: libraries.join(', '),
      })
    );
  }
  const files = matchFiles(process.cwd(), src);
  resetScan();
  const { updates, errors, warnings, skippedFiles } = await scanFiles(files, {
    pkg: library,
    validate: true,
    parsingFlags: { ...GT_PARSING_FLAGS_DEFAULT, ...parsingFlags },
    parsingOptions: { conditionNames },
  });
  return {
    entries: updates.map(toEntry),
    errors: errors.map(stripVTControlCharacters),
    warnings: warnings.map(stripVTControlCharacters),
    skippedFiles: [...new Set(skippedFiles.map(projectPath))],
  };
}
