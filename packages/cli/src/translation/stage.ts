import { logErrorAndExit } from '../console/logging.js';
import { sourceCatalogError } from './sourceCatalog.js';
import chalk from 'chalk';

import { findFilepath } from '../fs/findFilepath.js';
import { Settings, TranslateFlags } from '../types/index.js';
import { Updates } from 'generaltranslation';
import { logger } from '../console/logger.js';

import { createUpdates } from './parse.js';
import { InlineLibrary } from '../types/libraries.js';
import { resolveExtractionCacheOptions } from '../extraction/cache/extractionCache.js';

export async function aggregateInlineTranslations(
  options: TranslateFlags & { check?: boolean; sourceOnly?: boolean },
  settings: Settings,
  library: InlineLibrary,
  /** Receives each source file that could not be parsed. */
  skippedFiles?: string[],
  /** The source locale's translation file `gt generate` writes, which gives the content of cached entries. */
  translationFile?: string
): Promise<{
  updates: Updates;
  dictionary?: string;
  /** Saves what was extracted in gt-lock.json, once the command has not failed. */
  saveExtractionCache: () => void;
}> {
  // Resolve the dictionary path: --dictionary flag, then the `dictionary`
  // key from gt.config.json, then auto-detection (mirrors `gt validate`).
  const dictionary =
    options.dictionary ||
    settings.dictionary ||
    findFilepath([
      './dictionary.js',
      './src/dictionary.js',
      './dictionary.json',
      './src/dictionary.json',
      './dictionary.ts',
      './src/dictionary.ts',
    ]);

  // Validation cache hits contain hashes without source content.
  const cache = options.sourceOnly
    ? undefined
    : resolveExtractionCacheOptions(options, settings, true, translationFile);
  const { updates, errors, warnings, saveExtractionCache } =
    await createUpdates(
      options,
      settings.src,
      dictionary,
      library,
      !!options.sourceOnly,
      settings.files.gtJson.parsingFlags,
      settings.parsingOptions,
      skippedFiles,
      cache
    );

  if (options.sourceOnly) {
    if (errors.length) sourceCatalogError('The source scan failed', errors);
    // Extractors report some omitted messages only as warnings.
    if (warnings.length)
      sourceCatalogError(
        'Source-only generation stops on scan warnings',
        warnings
      );
    if (!updates.length)
      sourceCatalogError(
        'The scan found no inline content or dictionary entries'
      );
  }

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

  return { updates, dictionary, saveExtractionCache };
}
