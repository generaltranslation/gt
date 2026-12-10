import fs from 'node:fs';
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
  excludes: string[] = DEFAULT_PYTHON_SRC_EXCLUDES
): Promise<{ updates: Updates; errors: string[]; warnings: string[] }> {
  const updates: Updates = [];
  const errors: string[] = [];
  const warnings: string[] = [];

  // Match Python source files, excluding common non-source directories
  const patterns = filePatterns || DEFAULT_PYTHON_SRC_PATTERNS;
  const files = matchFiles(process.cwd(), [
    ...patterns,
    ...excludes.map((p) => `!${p}`),
  ]);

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
  dedupeUpdates(updates);
  linkDeriveUpdates(updates);

  return { updates, errors, warnings };
}
