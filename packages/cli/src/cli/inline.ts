import { Command } from 'commander';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { Content } from '@generaltranslation/format';
import { BaseCLI } from './base.js';
import { SupportedLibraries, TranslateFlags, Options } from '../types/index.js';
import {
  attachInlineTranslateFlags,
  attachMigrateFlags,
  attachTranslateFlags,
  attachValidateFlags,
} from './flags.js';
import { displayHeader, exitSync } from '../console/logging.js';
import { logger } from '../console/logger.js';
import { resolveLocaleFiles } from '../fs/config/parseFilesConfig.js';
import {
  incompleteSourceOnlyScanError,
  metadataRequiresSourceOnlyError,
  noFilesError,
  outdatedTranslationFilesError,
  skippedSourceFilesCheckError,
  skippedSourceFilesWarning,
  unreadableTranslationFileError,
  unsafeSourceOnlyOutputError,
} from '../console/index.js';
import {
  buildSourceMetadata,
  deriveMetadataPath,
  findSourceOnlyOutputConflict,
  resolveDictionaryPath,
} from './generateMetadata.js';
import { saveJSON } from '../fs/saveJSON.js';
import { loadJSON } from '../fs/loadJSON.js';
import { generateSettings } from '../config/generateSettings.js';
import { aggregateInlineTranslations } from '../translation/stage.js';
import { validateProject } from '../translation/validate.js';
import { handleMigrate, type MigrateFlags } from './commands/migrate.js';
import { displayTranslateSummary } from '../console/displayTranslateSummary.js';
import {
  clearWarnings,
  setExitCodeForFailedUploads,
} from '../state/translateWarnings.js';
import {
  Libraries,
  InlineLibrary,
  isInlineLibrary,
} from '../types/libraries.js';

type GenerateFlags = TranslateFlags & {
  check?: boolean;
  sourceOnly?: boolean;
  metadata?: boolean;
};

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The scan's file order differs between operating systems, so `data` takes the saved file's key order, and a run changes only the lines of messages that changed.
 * A message the saved file lacks goes after the message before it in the scan, since `data` lists saved messages first when a source file could not be parsed.
 */
function keepKeyOrder<T>(
  saved: Record<string, unknown>,
  data: Record<string, T>,
  scanned: Record<string, unknown>
): Record<string, T> {
  const added = new Map<string | undefined, string[]>();
  let previous: string | undefined;
  for (const key of new Set([...Object.keys(scanned), ...Object.keys(data)])) {
    if (!Object.hasOwn(data, key)) continue;
    if (Object.hasOwn(saved, key)) {
      previous = key;
      continue;
    }
    const after = added.get(previous);
    if (after) after.push(key);
    else added.set(previous, [key]);
  }
  const order = added.get(undefined) ?? [];
  for (const key of Object.keys(saved)) {
    if (!Object.hasOwn(data, key)) continue;
    order.push(key);
    // A loop, since spreading a large group into push() overflows the call stack.
    for (const next of added.get(key) ?? []) order.push(next);
  }
  // `order` holds only keys of `data`.
  return Object.fromEntries(order.map((key) => [key, data[key]!]));
}

/**
 * Stand in for a CLI tool that does any sort of inline content translations
 */
export class InlineCLI extends BaseCLI {
  constructor(
    command: Command,
    library: SupportedLibraries,
    additionalModules?: SupportedLibraries[]
  ) {
    super(command, library, additionalModules);
  }
  public init() {
    this.setupStageCommand();
    this.setupTranslateCommand();
    this.setupGenerateSourceCommand();
    this.setupValidateCommand();
    this.setupDownloadCommand();
    this.setupEnqueueCommand();
  }

  /** Allows framework adapters to describe their own default source scope. */
  protected getInlineSourceHelp(): string | undefined {
    return undefined;
  }

  /** Returns the inline parser used by generate and targeted validation. */
  protected getInlineLibrary(): InlineLibrary {
    return isInlineLibrary(this.library) ? this.library : Libraries.GT_REACT;
  }

  protected setupStageCommand(): void {
    attachInlineTranslateFlags(
      attachTranslateFlags(
        this.program
          .command('stage')
          .description(
            'Submits the project to the General Translation API for translation. Translations created using this command will require human approval.'
          )
      ),
      this.getInlineSourceHelp()
    ).action(async (options: TranslateFlags) => {
      displayHeader(
        'Staging project for translation with approval required...'
      );
      await this.handleStage(options);
      logger.endCommand('Done!');
    });
  }

  protected setupTranslateCommand(): void {
    attachInlineTranslateFlags(
      attachTranslateFlags(
        this.program
          .command('translate')
          .description(
            'Scans the project for a dictionary and inline translations and sends the updates to the General Translation API for translation.'
          )
      ),
      this.getInlineSourceHelp()
    ).action(async (options: TranslateFlags) => {
      displayHeader('Translating project...');
      await this.handleTranslate(options);
      logger.endCommand('Done!');
    });
  }

  /** Only for libraries whose messages are message trees. */
  protected setupMigrateCommand(): void {
    attachMigrateFlags(
      this.program
        .command('migrate')
        .description(
          'Carries the translations of messages and <T> content to the hashes the current version of General Translation gives them, so `gt translate` does not translate them again. Run `gt migrate` before `gt translate` or `gt stage`. Use your project ID and an API key (strongly recommended) or a saved `gt login` session. If you do not use the platform, run `gt migrate --local` before `gt generate`.'
        ),
      this.getInlineSourceHelp()
    ).action(async (options: MigrateFlags) => {
      displayHeader('Migrating translations...');
      const settings = await generateSettings(options, undefined, {
        requireConfig: true,
      });
      await handleMigrate(options, settings, this.library);
      displayTranslateSummary();
      setExitCodeForFailedUploads();
      clearWarnings();
      logger.endCommand('Done!');
    });
  }

  protected setupValidateCommand(): void {
    attachValidateFlags(
      this.program
        .command('validate [files...]')
        .description(
          'Scans the project for a dictionary and/or inline content and validates the project for errors.'
        ),
      this.getInlineSourceHelp()
    ).action(async (files: string[], options: Options) => {
      // startCommand here since we don't want to show the ascii title; it
      // renders the same intro while honoring --quiet.
      logger.startCommand('Validating project...');
      await this.handleValidate(options, files);
      logger.endCommand('Done!');
    });
  }

  protected setupGenerateSourceCommand(): void {
    attachInlineTranslateFlags(
      attachTranslateFlags(
        this.program
          .command('generate')
          .description(
            'Generate a translation file for the source locale. This command should be used if you are handling your own translations.'
          )
          .option(
            '--check',
            'Write nothing, and exit with code 1 if a translation file is out of date or a source file could not be parsed (with --ignore-errors, check against the messages the scan returned)',
            false
          )
          .option(
            '--source-only',
            'Write only the source locale translation file, without creating or updating target locale files',
            false
          )
          .option(
            '--metadata',
            'Write an adjacent <source>.metadata.json companion file alongside the source locale file (requires --source-only)',
            false
          )
      ),
      this.getInlineSourceHelp()
    ).action(async (initOptions: GenerateFlags) => {
      displayHeader('Generating source templates...');
      await this.handleGenerateSourceCommand(initOptions);
      logger.endCommand('Done!');
    });
  }

  protected async handleGenerateSourceCommand(
    initOptions: GenerateFlags
  ): Promise<void> {
    if (initOptions.metadata && !initOptions.sourceOnly) {
      logger.error(metadataRequiresSourceOnlyError);
      exitSync(1);
    }

    const settings = await generateSettings(initOptions, undefined, {
      requireConfig: true,
    });

    const sourceFile = settings.files?.placeholderPaths.gt
      ? resolveLocaleFiles(
          settings.files.placeholderPaths,
          settings.defaultLocale
        ).gt
      : undefined;

    if (initOptions.sourceOnly) {
      if (!sourceFile) {
        logger.error(noFilesError);
        exitSync(1);
      }
      const metadataFile = initOptions.metadata
        ? deriveMetadataPath(sourceFile)
        : undefined;
      const outputFiles = metadataFile
        ? [sourceFile, metadataFile]
        : [sourceFile];
      const conflict = findSourceOnlyOutputConflict(
        outputFiles,
        settings,
        resolveDictionaryPath(initOptions.dictionary, settings.dictionary)
      );
      if (conflict) {
        logger.error(
          unsafeSourceOnlyOutputError(
            path.relative(process.cwd(), conflict.outputPath),
            conflict.reason
          )
        );
        exitSync(1);
      }
    }

    const skippedFiles: string[] = [];
    const { updates, saveExtractionCache } = await aggregateInlineTranslations(
      initOptions,
      settings,
      this.getInlineLibrary(),
      skippedFiles,
      sourceFile
    );

    if (initOptions.sourceOnly) {
      if (skippedFiles.length > 0) {
        const skippedPaths = Array.from(new Set(skippedFiles), (file) =>
          path.relative(process.cwd(), file)
        );
        logger.error(incompleteSourceOnlyScanError(skippedPaths));
        exitSync(1);
      }

      const newData: Record<string, Content> = {};
      for (const update of updates) {
        const { source, metadata } = update;
        const { hash } = metadata;
        if (hash) {
          newData[hash] = source;
        }
      }

      const loadValidatedJson = (
        file: string
      ): Record<string, unknown> | null => {
        const saved = loadJSON(file);
        if (!isJsonObject(saved)) {
          if (fs.existsSync(file)) {
            logger.error(
              unreadableTranslationFileError(path.relative(process.cwd(), file))
            );
            exitSync(1);
          }
          return null;
        }
        return saved;
      };

      // `sourceFile` was verified above when `initOptions.sourceOnly` is true.
      const savedSource = loadValidatedJson(sourceFile!);
      const orderedSource = savedSource
        ? keepKeyOrder(savedSource, newData, newData)
        : newData;

      const outdated: [string, Record<string, unknown>][] = [];
      if (
        !isDeepStrictEqual(savedSource, JSON.parse(JSON.stringify(newData)))
      ) {
        outdated.push([sourceFile!, orderedSource]);
      }

      if (initOptions.metadata) {
        const metadataFile = deriveMetadataPath(sourceFile!);
        const savedMetadata = loadValidatedJson(metadataFile);
        const metadataData = buildSourceMetadata(
          updates,
          Object.keys(orderedSource)
        );
        if (
          !isDeepStrictEqual(
            savedMetadata,
            JSON.parse(JSON.stringify(metadataData))
          )
        ) {
          outdated.push([metadataFile, metadataData]);
        }
      }

      const outdatedPaths = outdated.map(([file]) =>
        path.relative(process.cwd(), file)
      );
      if (outdated.length === 0) {
        logger.step('Translation files are up to date.');
        saveExtractionCache();
        return;
      }
      if (initOptions.check) {
        logger.error(outdatedTranslationFilesError(outdatedPaths));
        exitSync(1);
      }
      if (initOptions.dryRun) {
        logger.step(`Dry run. Would write: ${outdatedPaths.join(', ')}`);
        return;
      }

      for (const [file, data] of outdated) {
        await saveJSON(file, data);
      }
      logger.step(`Saved: ${outdatedPaths.join(', ')}`);
      saveExtractionCache();
      return;
    }
    // A file that could not be parsed may hold the messages this run did not find, so nothing saved is removed.
    const keepSaved = skippedFiles.length > 0 && !initOptions.ignoreErrors;
    if (keepSaved) {
      // A set: a file is named by each part of the scan that could not parse it.
      const skippedPaths = Array.from(new Set(skippedFiles), (file) =>
        path.relative(process.cwd(), file)
      );
      if (initOptions.check) {
        logger.error(skippedSourceFilesCheckError(skippedPaths));
        exitSync(1);
      }
      logger.warn(skippedSourceFilesWarning(skippedPaths));
    }

    // Convert updates to the proper data format
    const newData: Record<string, Content> = {};
    for (const update of updates) {
      const { source, metadata } = update;
      const { hash } = metadata;
      if (hash) {
        newData[hash] = source;
      }
    }

    // Save source file if files.json is provided
    if (settings.files && settings.files.placeholderPaths.gt) {
      if (!sourceFile) {
        logger.error(noFilesError);
        exitSync(1);
      }
      // A set, since without [locale] in the output path every locale resolves to the source's file.
      const files = new Set([
        sourceFile,
        ...settings.locales.map(
          (locale) =>
            resolveLocaleFiles(settings.files.placeholderPaths, locale).gt
        ),
      ]);
      const savedSource = loadJSON(sourceFile);
      // The messages each file holds after this run: those found, and with them, when a file was skipped, those the source file had.
      const source = { ...(keepSaved && savedSource), ...newData };
      const outdated: [string, Record<string, unknown>][] = [];
      for (const file of files) {
        if (!file) continue;
        const saved = file === sourceFile ? savedSource : loadJSON(file);
        if (
          (keepSaved || file !== sourceFile) &&
          saved === null &&
          fs.existsSync(file)
        ) {
          // Generating over it would replace what cannot be read: a locale's translations, or the messages this run keeps.
          logger.error(
            unreadableTranslationFileError(path.relative(process.cwd(), file))
          );
          exitSync(1);
        }
        // A locale file keeps its translations of the messages still in the source.
        const data =
          file === sourceFile
            ? source
            : {
                ...(keepSaved && saved),
                ...Object.fromEntries(
                  Object.keys(source).map((key) => [
                    key,
                    saved && Object.hasOwn(saved, key)
                      ? saved[key]
                      : source[key],
                  ])
                ),
              };
        // Compared as the JSON that would be saved: an extractor's objects can differ from a parsed file in ways saving removes.
        if (!isDeepStrictEqual(saved, JSON.parse(JSON.stringify(data)))) {
          outdated.push([
            file,
            saved ? keepKeyOrder(saved, data, newData) : data,
          ]);
        }
      }
      const outdatedPaths = outdated.map(([file]) =>
        path.relative(process.cwd(), file)
      );
      if (outdated.length === 0) {
        logger.step('Translation files are up to date.');
        saveExtractionCache();
        return;
      }
      if (initOptions.check) {
        logger.error(outdatedTranslationFilesError(outdatedPaths));
        exitSync(1);
      }
      if (initOptions.dryRun) {
        logger.step(`Dry run. Would write: ${outdatedPaths.join(', ')}`);
        return;
      }

      for (const [file, data] of outdated) {
        await saveJSON(file, data);
      }
      logger.step(`Saved: ${outdatedPaths.join(', ')}`);
    } else if (initOptions.check) {
      // Passing would report files that were never compared as up to date.
      logger.error(noFilesError);
      exitSync(1);
    }
    saveExtractionCache();
  }

  protected async handleValidate(
    initOptions: Options,
    files?: string[]
  ): Promise<void> {
    const settings = await generateSettings(initOptions, undefined, {
      requireConfig: true,
    });

    // First run the base class's handleTranslate method
    const options = { ...initOptions, ...settings };

    // Fallback to gt-react
    const pkg = this.getInlineLibrary();

    if (files && files.length > 0) {
      // Validate specific files using createInlineUpdates
      await validateProject(options, pkg, files);
    } else {
      // Validate whole project as before
      await validateProject(options, pkg);
    }
  }
}
