import { logErrorAndExit, stripAnsi } from '../console/logging.js';
import chalk from 'chalk';
import findFilepath from '../fs/findFilepath.js';
import { Options, Settings } from '../types/index.js';
import { Updates } from 'generaltranslation';
import { logger } from '../console/logger.js';

import { createUpdates } from './parse.js';
import { createInlineUpdates } from '../react/parse/createInlineUpdates.js';
import { InlineLibrary, Libraries } from '../types/libraries.js';
import { extractInlineFromProject } from './extractInline.js';
import type { PrimaryInlineExtractor } from '@generaltranslation/vue-extractor/integration';

// Types for programmatic validation API
export type ValidationLevel = 'error' | 'warning';

export type ValidationMessage = {
  level: ValidationLevel;
  message: string;
};

export type ValidationResult = Record<string, ValidationMessage[]>;

/**
 * Shared validation logic - returns raw results from createUpdates/createInlineUpdates
 */
async function runValidation(
  settings: Options & Settings,
  pkg: InlineLibrary,
  files?: string[]
): Promise<{ updates: Updates; errors: string[]; warnings: string[] }> {
  // Files the scan could not read: their content was never validated.
  const skippedFiles: string[] = [];
  const result = await scanForValidation(settings, pkg, skippedFiles, files);
  const skippedErrors = [...new Set(skippedFiles)].map(
    (file) =>
      `${file}: File could not be parsed, so its content was not validated`
  );
  return { ...result, errors: [...result.errors, ...skippedErrors] };
}

async function scanForValidation(
  settings: Options & Settings,
  pkg: InlineLibrary,
  skippedFiles: string[],
  files?: string[]
): Promise<{ updates: Updates; errors: string[]; warnings: string[] }> {
  if (files && files.length > 0) {
    const extractPrimary: PrimaryInlineExtractor | undefined =
      pkg === Libraries.GT_VUE
        ? undefined
        : (primaryFiles) =>
            createInlineUpdates(
              pkg,
              true,
              primaryFiles,
              settings.files.gtJson.parsingFlags,
              settings.parsingOptions,
              skippedFiles
            );
    return extractInlineFromProject(
      pkg,
      files,
      settings.files.gtJson.parsingFlags,
      settings.parsingOptions,
      extractPrimary,
      settings.tsconfig || undefined
    );
  }

  // Full project validation
  // Use local variable to avoid mutating caller's settings object
  const dictionary =
    settings.dictionary ||
    findFilepath([
      './dictionary.js',
      './src/dictionary.js',
      './dictionary.json',
      './src/dictionary.json',
      './dictionary.ts',
      './src/dictionary.ts',
    ]);

  return createUpdates(
    settings,
    settings.src,
    dictionary,
    pkg,
    true,
    settings.files.gtJson.parsingFlags,
    settings.parsingOptions,
    skippedFiles
  );
}

/**
 * Parse file path from error/warning string in withLocation format: "filepath (line:col): message"
 */
function parseFileFromMessage(msg: string): { file: string; message: string } {
  // First try to match with location format: "filepath (line:col): message"
  // Using [\s\S] instead of . with /s flag for ES5 compatibility
  const withLocation = msg.match(/^(.+)\s+\(\d+:\d+\)\s*:\s*([\s\S]+)$/);
  if (withLocation) {
    return { file: withLocation[1].trim(), message: withLocation[2].trim() };
  }

  // Fallback: find the last ": " pattern (handles Windows paths like C:\...)
  const lastColonSpace = msg.lastIndexOf(': ');
  if (lastColonSpace > 0) {
    return {
      file: msg.substring(0, lastColonSpace).trim(),
      message: msg.substring(lastColonSpace + 2).trim(),
    };
  }

  // No file found - use empty string as key for "global" messages
  return { file: '', message: msg };
}

/**
 * Programmatic API for validation - returns structured results instead of logging/exiting.
 * Equivalent to running `gt validate` but returns data.
 */
export async function getValidateJson(
  settings: Options & Settings,
  // TODO: fix compatability more generally so do not have to do this
  pkg:
    | `${typeof Libraries.GT_REACT}`
    | `${typeof Libraries.GT_NEXT}`
    | `${typeof Libraries.GT_REACT_NATIVE}`
    | `${typeof Libraries.GT_VUE}`,
  files?: string[]
): Promise<ValidationResult> {
  const validatedPkg: InlineLibrary =
    pkg === Libraries.GT_VUE
      ? Libraries.GT_VUE
      : pkg === Libraries.GT_NEXT
        ? Libraries.GT_NEXT
        : pkg === Libraries.GT_REACT_NATIVE
          ? Libraries.GT_REACT_NATIVE
          : Libraries.GT_REACT;
  const { errors, warnings } = await runValidation(
    settings,
    validatedPkg,
    files
  );

  const result: ValidationResult = {};

  const addMessage = (
    file: string,
    level: ValidationLevel,
    message: string
  ) => {
    if (!result[file]) {
      result[file] = [];
    }
    result[file].push({ level, message });
  };

  for (const error of errors) {
    const { file, message } = parseFileFromMessage(stripAnsi(error));
    addMessage(file, 'error', message);
  }
  for (const warning of warnings) {
    const { file, message } = parseFileFromMessage(stripAnsi(warning));
    addMessage(file, 'warning', message);
  }

  return result;
}

export async function validateProject(
  settings: Options & Settings,
  pkg: InlineLibrary,
  files?: string[]
): Promise<void> {
  const { updates, errors, warnings } = await runValidation(
    settings,
    pkg,
    files
  );

  if (warnings.length > 0) {
    logger.warn(
      chalk.yellow(
        `CLI tool encountered ${warnings.length} warnings while scanning for translatable content.`
      ) +
        '\n' +
        warnings
          .map((warning) => chalk.yellow('• ') + chalk.white(warning))
          .join('\n')
    );
  }

  if (errors.length > 0) {
    logErrorAndExit(
      chalk.red(
        `Error: CLI tool encountered ${errors.length} syntax errors while scanning for translatable content.\n` +
          errors
            .map((error) => chalk.red('• ') + chalk.white(error) + '\n')
            .join('')
      )
    );
  }

  if (updates.length === 0) {
    logger.error(
      chalk.red(
        `No inline content or dictionaries were found for ${chalk.green(
          pkg
        )}. Are you sure you're running this command in the right directory?`
      )
    );
  } else {
    logger.success(
      chalk.green(
        `Success! Found ${updates.length} translatable entries for ${chalk.green(
          pkg
        )}.`
      )
    );
  }
}
