import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import { logger } from '../console/logger.js';
import { logErrorAndExit } from '../console/logging.js';
import { resolveLocaleFiles } from '../fs/config/parseFilesConfig.js';
import { saveJSON } from '../fs/saveJSON.js';
import type { Settings } from '../types/index.js';
import type { CatalogMigration, LegacyTranslations } from './migrateCatalog.js';

/** A translation file of one locale, its text as read, and the translations by hash it holds. */
type LocalFile = {
  filePath: string;
  content: string;
  translations: Record<string, unknown>;
};

const createLocalMigrateError = (
  whatHappened: string,
  fix: string,
  details?: string[]
) =>
  createDiagnosticMessage({
    source: 'gt',
    severity: 'Error',
    whatHappened,
    fix,
    ...(details && { details }),
  });

const createChangedTranslationFileWarning = (filePath: string) =>
  createDiagnosticMessage({
    source: 'gt',
    severity: 'Warning',
    whatHappened: `${filePath} changed while \`gt migrate\` ran, so its migrated translations were not written`,
    fix: 'Run `gt migrate` again',
  });

const noLocalFilesError = createLocalMigrateError(
  'No projectId is set and gt.config.json has no files.gt.output, so there are no translations to migrate',
  'Set files.gt.output to the path of your translation files, such as "public/_gt/[locale].json", or set projectId (or GT_PROJECT_ID) to migrate the translations of a General Translation project'
);

const sharedLocalFileError = createLocalMigrateError(
  'files.gt.output has no [locale] placeholder, so every locale shares one file and its translations cannot be told apart',
  'Add [locale] to files.gt.output, such as "public/_gt/[locale].json"'
);

const createUnreadableTranslationFileError = (
  filePath: string,
  problem: string,
  details?: string[]
) =>
  createLocalMigrateError(
    `${filePath} ${problem}, so its translations cannot be migrated`,
    'Fix the file, then run `gt migrate` again',
    details
  );

const createWrappedTranslationFileError = (filePath: string) =>
  createLocalMigrateError(
    `${filePath} wraps its translations in { "type": "GTJSON", "data" }, which \`gt generate\` does not read`,
    'Move the translations to the top level of the file, then run `gt migrate` again'
  );

/** The translations in the files at `files.gt.output`, by locale. */
export function readLocalTranslations(settings: Settings): {
  legacy: LegacyTranslations;
  files: Record<string, LocalFile>;
} {
  const placeholderPaths = settings.files?.placeholderPaths;
  if (!placeholderPaths?.gt) return logErrorAndExit(noLocalFilesError);
  // placeholderPaths.gt is set, so every locale resolves to a path.
  const sourcePath = resolveLocaleFiles(
    placeholderPaths,
    settings.defaultLocale
  ).gt!;
  // Keyed by locales from settings, so without a prototype.
  const files: Record<string, LocalFile> = Object.create(null);
  const legacy: LegacyTranslations = Object.create(null);
  for (const locale of settings.locales) {
    const filePath = resolveLocaleFiles(placeholderPaths, locale).gt!;
    if (filePath === sourcePath) return logErrorAndExit(sharedLocalFileError);
    const file = readLocalFile(filePath);
    if (!file) continue;
    files[locale] = file;
    legacy[locale] = file.translations;
  }
  return { legacy, files };
}

function readLocalFile(filePath: string): LocalFile | undefined {
  if (!fs.existsSync(filePath)) return undefined;
  const displayPath = path.relative(process.cwd(), filePath);
  const text = fs.readFileSync(filePath, 'utf8');
  let content: unknown;
  try {
    content = JSON.parse(text);
  } catch (error) {
    const details = formatDiagnosticErrorDetails(error);
    return logErrorAndExit(
      createUnreadableTranslationFileError(
        displayPath,
        'is not valid JSON',
        details ? [details] : undefined
      )
    );
  }
  if (!isRecord(content)) {
    return logErrorAndExit(
      createUnreadableTranslationFileError(
        displayPath,
        'does not hold translations by hash'
      )
    );
  }
  // `gt generate`, which runs next, reads and rewrites the file's top level.
  if (content.type === 'GTJSON') {
    return logErrorAndExit(createWrappedTranslationFileError(displayPath));
  }
  return { filePath, content: text, translations: content };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Adds each migrated translation to its locale's file under its current hash, where the file has no translation of that message yet or only its source text, as `gt generate` fills it in.
 * Keeps the previous hashes, which `gt generate` removes, and leaves a file that changed since it was read for a rerun.
 *
 * @returns The files that changed, written unless `dryRun` is set, and those left because they changed since they were read.
 */
export async function writeLocalMigration(
  files: Record<string, LocalFile>,
  migration: CatalogMigration,
  currentEntries: Record<string, unknown>,
  dryRun: boolean
): Promise<{ changed: string[]; skipped: string[] }> {
  const changed: string[] = [];
  const skipped: string[] = [];
  for (const [locale, result] of Object.entries(migration.locales)) {
    const file = Object.hasOwn(files, locale) ? files[locale] : undefined;
    if (!file) continue;
    let changes = 0;
    for (const [hash, translation] of Object.entries(result.translations)) {
      const saved = Object.hasOwn(file.translations, hash)
        ? file.translations[hash]
        : undefined;
      // A null value is no translation, as the catalog reader takes it.
      if (saved != null) {
        if (
          isDeepStrictEqual(saved, asJson(translation)) ||
          !isDeepStrictEqual(saved, asJson(currentEntries[hash]))
        ) {
          continue;
        }
      }
      file.translations[hash] = translation;
      changes++;
    }
    if (changes === 0) continue;
    if (!dryRun) {
      if (readText(file.filePath) !== file.content) {
        logger.warn(
          createChangedTranslationFileWarning(
            path.relative(process.cwd(), file.filePath)
          )
        );
        skipped.push(file.filePath);
        continue;
      }
      await saveJSON(file.filePath, file.translations);
    }
    changed.push(file.filePath);
  }
  return { changed, skipped };
}

function readText(filePath: string): string | undefined {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return undefined;
  }
}

/** A value as a parsed file holds it. */
function asJson(value: unknown): unknown {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}
