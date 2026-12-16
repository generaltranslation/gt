import type { OnSourceEntry } from '../../translation/sourceMetadata.js';
import fs from 'node:fs';
import fg from 'fast-glob';
import { Updates } from 'generaltranslation';
import {
  extractFromPythonSource,
  getIncompleteFiles,
  startExtraction,
} from '@generaltranslation/python-extractor';
import { mapExtractionResultsToUpdates } from '../../extraction/mapToUpdates.js';
import {
  calculateHashes,
  dedupeUpdates,
  linkDeriveUpdates,
} from '../../extraction/postProcess.js';
import { matchFiles } from '../../fs/matchFiles.js';
import {
  DEFAULT_PYTHON_SRC_PATTERNS,
  DEFAULT_PYTHON_SRC_EXCLUDES,
} from '../../config/generateSettings.js';

export async function createPythonInlineUpdates(
  filePatterns: string[] | undefined,
  /** Receives each file that could not be fully parsed, a matched one or a module read for it: messages of its are missing from the updates. */
  skippedFiles: string[],
  onSourceEntry: OnSourceEntry | undefined
): Promise<{ updates: Updates; errors: string[]; warnings: string[] }> {
  const updates: Updates = [];
  const errors: string[] = [];
  const warnings: string[] = [];

  // Match Python source files, excluding common non-source directories
  const patterns = filePatterns || DEFAULT_PYTHON_SRC_PATTERNS;
  const cwd = process.cwd();
  const matched = matchFiles(cwd, [
    ...patterns,
    ...DEFAULT_PYTHON_SRC_EXCLUDES.map((p) => `!${p}`),
  ]);
  // The default excludes prune what a glob finds, not a file named exactly, as in `gt validate tests/test_app.py`; the caller's own excludes prune both.
  const named = matchFiles(
    cwd,
    patterns.filter(
      (pattern) => pattern.startsWith('!') || !fg.isDynamicPattern(pattern)
    )
  );
  const files = [...new Set([...matched, ...named])].filter((file) =>
    file.endsWith('.py')
  );

  startExtraction();
  for (const file of files) {
    const code = await fs.promises.readFile(file, 'utf8');
    try {
      const {
        results,
        errors: fileErrors,
        warnings: fileWarnings,
      } = await extractFromPythonSource(code, file);

      updates.push(...mapExtractionResultsToUpdates(results));
      errors.push(...fileErrors);
      warnings.push(...fileWarnings);
    } catch (error) {
      errors.push(`Error extracting from ${file}: ${String(error)}`);
    }
  }

  skippedFiles.push(...getIncompleteFiles());

  // Post processing steps
  await calculateHashes(updates);
  dedupeUpdates(updates, onSourceEntry, undefined);
  linkDeriveUpdates(updates);

  return { updates, errors, warnings };
}
