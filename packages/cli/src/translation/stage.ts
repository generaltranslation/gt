import path from 'node:path';
import { checkMetadataInputs } from './metadataPath.js';
import type { SourceMetadata } from './sourceMetadata.js';
import { logErrorAndExit } from '../console/logging.js';
import chalk from 'chalk';

import { DEFAULT_DICTIONARY_PATHS } from '../config/defaults.js';
import { findFilepath } from '../fs/findFilepath.js';
import { Settings, TranslateFlags } from '../types/index.js';
import { Updates } from 'generaltranslation';
import { logger } from '../console/logger.js';

import { createUpdates } from './parse.js';
import { InlineLibrary } from '../types/libraries.js';
import { resolveExtractionCacheOptions } from '../extraction/cache/extractionCache.js';

export async function aggregateInlineTranslations(
  options: TranslateFlags & { check?: boolean },
  settings: Settings,
  library: InlineLibrary,
  /** Receives each source file that could not be parsed. */
  skippedFiles: string[] | undefined,
  /** The source locale's translation file `gt generate` writes, which gives the content of cached entries. */
  translationFile: string | undefined,
  sourceMetadata: SourceMetadata | undefined
): Promise<{
  updates: Updates;
  /** Saves what was extracted in gt-lock.json, once the command has not failed. */
  saveExtractionCache: () => void;
}> {
  const configured = options.dictionary || settings.dictionary;
  const selected = configured || findFilepath(DEFAULT_DICTIONARY_PATHS);
  // loadJSON resolves ".." before following symlinks.
  const dictionary =
    sourceMetadata && selected.endsWith('.json')
      ? path.resolve(selected)
      : selected;

  if (sourceMetadata) {
    checkMetadataInputs(sourceMetadata.path, [
      dictionary,
      ...(!configured ? DEFAULT_DICTIONARY_PATHS : []),
      settings.config,
      options.tsconfig && path.resolve(options.tsconfig),
      'package.json',
    ]);
  }

  // ---- CREATING UPDATES ---- //
  const { updates, errors, warnings, saveExtractionCache } =
    await createUpdates(
      options,
      settings.src,
      dictionary,
      library,
      false,
      settings.files.gtJson.parsingFlags,
      settings.parsingOptions,
      skippedFiles,
      resolveExtractionCacheOptions(options, settings, true, translationFile),
      sourceMetadata
    );

  if (warnings.length > 0) {
    logger.warn(
      chalk.yellow(
        `CLI tool encountered ${warnings.length} warnings while scanning for translatable content.\n` +
          warnings
            .map(
              (warning) => chalk.yellow('• Warning: ') + chalk.white(warning)
            )
            .join('\n')
      )
    );
  }

  if (errors.length > 0) {
    if (options.ignoreErrors) {
      logger.warn(
        chalk.yellow(
          `Warning: CLI tool encountered ${errors.length} syntax errors while scanning for translatable content. These components will not be translated.\n` +
            errors
              .map((error) => chalk.yellow('• ') + chalk.white(error) + '\n')
              .join('')
        )
      );
    } else {
      logErrorAndExit(
        chalk.red(
          `Error: CLI tool encountered ${errors.length} syntax errors while scanning for translatable content. ${chalk.gray('To ignore these errors, re-run with --ignore-errors')}\n` +
            errors
              .map((error) => chalk.red('• ') + chalk.white(error) + '\n')
              .join('')
        )
      );
    }
  }

  if (updates.length == 0) {
    logger.error(
      chalk.red(
        `No inline content or dictionaries were found for ${chalk.green(
          library
        )}. Are you sure you're running this command in the right directory?`
      )
    );
  }

  return { updates, saveExtractionCache };
}
