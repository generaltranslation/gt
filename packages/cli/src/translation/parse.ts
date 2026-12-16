import type { OnSourceEntry, SourceMetadata } from './sourceMetadata.js';
import { Updates } from 'generaltranslation';
import { TranslateFlags } from '../types/index.js';
import fs from 'fs';
import { logger } from '../console/logger.js';
import { loadJSON } from '../fs/loadJSON.js';
import { createDictionaryUpdates } from '../react/parse/createDictionaryUpdates.js';
import { createInlineUpdates } from '../react/parse/createInlineUpdates.js';
import { createPythonInlineUpdates } from '../python/parse/createPythonInlineUpdates.js';
import { createESBuildConfig } from '../react/config/createESBuildConfig.js';
import chalk from 'chalk';
import type {
  ParsingConfigOptions,
  ResolvedGTParsingFlags,
} from '../types/parsing.js';
import { exitSync } from '../console/logging.js';
import {
  InlineLibrary,
  isPythonLibrary,
  Libraries,
} from '../types/libraries.js';
import { extractInlineFromProject } from './extractInline.js';
import type { PrimaryInlineExtractor } from '@generaltranslation/vue-extractor/integration';
import {
  ExtractionCache,
  type ExtractionCacheOptions,
} from '../extraction/cache/extractionCache.js';

/** Scans `src` for inline content with the extractor of `pkg`. */
export function createInlineUpdatesForLibrary(
  pkg: InlineLibrary,
  src: string[] | undefined,
  validate: boolean,
  parsingFlags: ResolvedGTParsingFlags,
  parsingOptions: ParsingConfigOptions,
  tsconfig: string | undefined,
  skippedFiles: string[],
  cache: ExtractionCache | undefined,
  onSourceEntry: OnSourceEntry | undefined
): Promise<{ updates: Updates; errors: string[]; warnings: string[] }> {
  const extractPrimary: PrimaryInlineExtractor | undefined =
    pkg === Libraries.GT_VUE
      ? undefined
      : (primaryPatterns) =>
          isPythonLibrary(pkg)
            ? createPythonInlineUpdates(
                primaryPatterns,
                skippedFiles,
                onSourceEntry
              )
            : createInlineUpdates(
                pkg,
                validate,
                primaryPatterns,
                parsingFlags,
                parsingOptions,
                skippedFiles,
                cache,
                onSourceEntry
              );
  return extractInlineFromProject(
    pkg,
    src,
    parsingFlags,
    parsingOptions,
    extractPrimary,
    tsconfig,
    onSourceEntry
  );
}

/**
 * Searches for gt-react or gt-next dictionary files and creates updates for them,
 * as well as inline updates for <T> tags and useGT()/getGT() calls
 *
 * @param options - The options object
 * @param sourceDictionary - The source dictionary file path
 * @param pkg - The package name
 * @returns An object containing the updates and errors
 */
export async function createUpdates(
  options: TranslateFlags,
  src: string[] | undefined,
  sourceDictionary: string | undefined,
  pkg: InlineLibrary,
  validate: boolean,
  parsingFlags: ResolvedGTParsingFlags,
  parsingOptions: ParsingConfigOptions,
  /** Receives each file the scan could not fully read. */
  skippedFiles: string[] = [],
  /** Reuses and saves extraction results in gt-lock.json; without it every file is scanned. */
  extractionCache: ExtractionCacheOptions | undefined,
  sourceMetadata: SourceMetadata | undefined
): Promise<{
  updates: Updates;
  errors: string[];
  warnings: string[];
  /** Saves what the run extracted in gt-lock.json, for a command that finished without failing. */
  saveExtractionCache: () => void;
}> {
  // Only the JavaScript extractor below reads and writes the cache.
  const cache =
    extractionCache && pkg !== Libraries.GT_VUE && !isPythonLibrary(pkg)
      ? ExtractionCache.open(
          extractionCache,
          pkg,
          validate,
          parsingFlags,
          parsingOptions
        )
      : undefined;
  let updates: Updates = [];
  let errors: string[] = [];
  let warnings: string[] = [];

  // Parse dictionary with esbuildConfig
  if (
    sourceDictionary &&
    fs.existsSync(sourceDictionary) &&
    fs.statSync(sourceDictionary).isFile()
  ) {
    if (sourceDictionary.endsWith('.json')) {
      updates = [
        ...updates,
        ...(await createDictionaryUpdates(
          sourceDictionary,
          errors,
          warnings,
          undefined,
          skippedFiles
        )),
      ];
    } else {
      let esbuildConfig;
      if (options.tsconfig) {
        const jsconfig = loadJSON(options.tsconfig);
        if (!jsconfig) {
          logger.error(
            `Failed to resolve jsconfig.json or tsconfig.json at provided filepath: "${options.tsconfig}"`
          );
          exitSync(1);
        }
        esbuildConfig = createESBuildConfig(jsconfig);
      } else {
        esbuildConfig = createESBuildConfig({});
      }
      updates = [
        ...updates,
        ...(await createDictionaryUpdates(
          sourceDictionary,
          errors,
          warnings,
          esbuildConfig,
          skippedFiles
        )),
      ];
    }
    if (sourceMetadata) {
      for (const { metadata } of updates) sourceMetadata.record(metadata);
    }
  }
  // Scan through project for translatable content
  const {
    updates: newUpdates,
    errors: newErrors,
    warnings: newWarnings,
  } = await createInlineUpdatesForLibrary(
    pkg,
    src,
    validate,
    parsingFlags,
    parsingOptions,
    options.tsconfig || undefined,
    skippedFiles,
    cache,
    sourceMetadata?.record
  );

  errors = [...errors, ...newErrors];
  warnings = [...warnings, ...newWarnings];
  updates = [...updates, ...newUpdates];

  // Validate user-supplied IDs without using them as translation lookup keys.
  const idHashMap = new Map<string, string>();
  const hashlessIds = new Set<string>();
  const warnedHashlessDuplicateIds = new Set<string>();
  const duplicateIds = new Set<string>();

  const warnHashlessDuplicateId = (id: string) => {
    if (warnedHashlessDuplicateIds.has(id)) return;
    warnings.push(
      `Duplicate id ${chalk.blue(
        id
      )} includes at least one entry without a hash. Hashless duplicate IDs cannot be compared, and later entries may overwrite earlier entries.`
    );
    warnedHashlessDuplicateIds.add(id);
  };

  const validateId = (id: string | undefined, hash: string | undefined) => {
    if (!id) return;
    if (!hash) {
      if (hashlessIds.has(id) || idHashMap.has(id)) {
        warnHashlessDuplicateId(id);
      }
      hashlessIds.add(id);
      return;
    }

    if (hashlessIds.has(id)) {
      warnHashlessDuplicateId(id);
    }

    const existingHash = idHashMap.get(id);
    if (existingHash !== undefined) {
      if (existingHash !== hash) {
        errors.push(
          `Hashes don't match on two components with the same id: ${chalk.blue(
            id
          )}. Check your ${chalk.green(
            '<T>'
          )} tags and dictionary entries and make sure you're not accidentally duplicating IDs.`
        );
        duplicateIds.add(id);
      }
    } else {
      idHashMap.set(id, hash);
    }
  };

  for (const { metadata } of updates) validateId(metadata.id, metadata.hash);
  sourceMetadata?.validateAdditionalIds(validateId, duplicateIds);
  updates = updates.filter(
    ({ metadata: { id, hash } }) =>
      !id ||
      !duplicateIds.has(id) ||
      (hash && sourceMetadata?.hasValidSite(hash))
  );

  if (pkg === Libraries.GT_SVELTE && sourceDictionary) {
    // A Svelte msg() and a dictionary entry can share an ICU hash.
    const inherited = new Set(
      updates
        .filter(({ metadata }) => metadata.requiresReview === undefined)
        .map(({ metadata }) => metadata.hash)
    );
    for (const { metadata } of updates) {
      if (
        metadata.requiresReview === false &&
        metadata.hash &&
        inherited.has(metadata.hash)
      ) {
        delete metadata.requiresReview;
      }
    }
  }

  // A run that exits on its errors saves nothing.
  const saves =
    cache &&
    extractionCache?.write &&
    (errors.length === 0 || (!validate && options.ignoreErrors));
  const extracted = updates;
  return {
    updates,
    errors,
    warnings,
    saveExtractionCache: () => {
      if (saves) cache.write(extracted);
    },
  };
}
