import { Updates } from 'generaltranslation';
import { TranslateFlags } from '../types/index.js';
import fs from 'fs';
import { logger } from '../console/logger.js';
import { loadJSON } from '../fs/loadJSON.js';
import { createDictionaryUpdates } from '../react/parse/createDictionaryUpdates.js';
import { createInlineUpdates } from '../react/parse/createInlineUpdates.js';
import { findFilepath } from '../fs/findFilepath.js';
import { createBloodInlineUpdates } from '../blood/parse/readBloodMessages.js';
import { createPythonInlineUpdates } from '../python/parse/createPythonInlineUpdates.js';
import { createESBuildConfig } from '../react/config/createESBuildConfig.js';
import chalk from 'chalk';
import type {
  ParsingConfigOptions,
  ResolvedGTParsingFlags,
} from '../types/parsing.js';
import { exitSync } from '../console/logging.js';
import {
  type InlineLibrary,
  isPythonLibrary,
  Libraries,
} from '../types/libraries.js';
import { extractInlineFromProject } from './extractInline.js';
import { DEFAULT_VUE_MODULE_PATTERNS } from '@generaltranslation/vue-extractor/integration';
import {
  ExtractionCache,
  type ExtractionCacheOptions,
} from '../extraction/cache/extractionCache.js';

export function inlineDictionary(
  library: InlineLibrary,
  configured: string | undefined
) {
  if (library === Libraries.GT_BLOOD) return undefined;
  return (
    configured ||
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

/** Scans `src` for inline content with the extractor of `pkg`. */
export async function createInlineUpdatesForLibrary(
  pkg: InlineLibrary,
  src: string[] | undefined,
  validate: boolean,
  parsingFlags: ResolvedGTParsingFlags,
  parsingOptions: ParsingConfigOptions,
  tsconfig: string | undefined,
  skippedFiles: string[],
  extractionCache: ExtractionCacheOptions | undefined,
  preserveOccurrences = false
) {
  if (pkg === Libraries.GT_BLOOD) {
    const result = await createBloodInlineUpdates(
      src,
      parsingFlags.includeSourceCodeContext,
      preserveOccurrences
    );
    return { ...result, cache: undefined };
  }
  let cache: ExtractionCache | undefined;
  const result = await extractInlineFromProject(
    pkg,
    src,
    parsingFlags,
    parsingOptions,
    (patterns, messageLibraries) => {
      if (isPythonLibrary(pkg)) {
        return createPythonInlineUpdates(
          patterns,
          skippedFiles,
          preserveOccurrences
        );
      }
      if (extractionCache) {
        cache = ExtractionCache.open(
          extractionCache,
          pkg,
          validate,
          parsingFlags,
          parsingOptions,
          messageLibraries
        );
      }
      return createInlineUpdates(
        pkg,
        validate,
        patterns ??
          (messageLibraries.includes(Libraries.GT_VUE)
            ? [...DEFAULT_VUE_MODULE_PATTERNS]
            : undefined),
        parsingFlags,
        parsingOptions,
        skippedFiles,
        cache,
        preserveOccurrences,
        messageLibraries
      );
    },
    tsconfig
  );
  return { ...result, cache };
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
  options: TranslateFlags & { sourceOnly?: boolean },
  src: string[] | undefined,
  sourceDictionary: string | undefined,
  pkg: InlineLibrary,
  validate: boolean,
  parsingFlags: ResolvedGTParsingFlags,
  parsingOptions: ParsingConfigOptions,
  /** Receives each file the scan could not fully read. */
  skippedFiles: string[] = [],
  /** Reuses and saves extraction results in gt-lock.json; without it every file is scanned. */
  extractionCache?: ExtractionCacheOptions
): Promise<{
  updates: Updates;
  errors: string[];
  warnings: string[];
  /** Saves what the run extracted in gt-lock.json, for a command that finished without failing. */
  saveExtractionCache: () => void;
}> {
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
  } else if (options.sourceOnly && sourceDictionary) {
    skippedFiles.push(sourceDictionary);
  }
  // Scan through project for translatable content
  const {
    updates: newUpdates,
    errors: newErrors,
    warnings: newWarnings,
    cache,
  } = await createInlineUpdatesForLibrary(
    pkg,
    src,
    validate,
    parsingFlags,
    parsingOptions,
    options.tsconfig || undefined,
    skippedFiles,
    extractionCache,
    options.sourceOnly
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

  updates = updates.map((update) => {
    const { id, hash } = update.metadata;
    if (!id) return update;
    if (!hash) {
      if (hashlessIds.has(id) || idHashMap.has(id)) {
        warnHashlessDuplicateId(id);
      }
      hashlessIds.add(id);
      return update;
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
    return update;
  });

  updates = updates.filter(
    (update) => !update.metadata.id || !duplicateIds.has(update.metadata.id)
  );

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
