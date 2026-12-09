import fs from 'node:fs';
import path from 'node:path';
import { UserAuthError } from '@generaltranslation/auth';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import { workflowFailureMessage } from '../../console/index.js';
import { logger } from '../../console/logger.js';
import { exitSync, logErrorAndExit } from '../../console/logging.js';
import type {
  Settings,
  SupportedLibraries,
  TranslateFlags,
} from '../../types/index.js';
import { collectFiles } from '../../formats/files/collectFiles.js';
import {
  readLockfile,
  writeLockfile,
  type DownloadedVersionEntry,
} from '../../fs/config/downloadedVersions.js';
import { resolveLocaleFiles } from '../../fs/config/parseFilesConfig.js';
import type { ProjectHandle } from 'generaltranslation';
import { requireProject } from '../../utils/api.js';
import { TEMPLATE_FILE_ID } from '../../utils/constants.js';
import { BranchStep } from '../../workflows/steps/BranchStep.js';
import {
  migrateCatalog,
  type CatalogEntryMetadata,
  type CatalogMigration,
  type LegacyCatalog,
} from '../../migrate/migrateCatalog.js';
import {
  downloadLegacyCatalog,
  parseGtJson,
  type LegacyVersion,
} from '../../migrate/downloadLegacyCatalog.js';
import {
  getSeedVersionId,
  serializeTranslations,
  uploadMigration,
} from '../../migrate/uploadMigration.js';
import { hashStringSync } from '../../utils/hash.js';
import { hasValidCredentials, hasValidLocales } from './utils/validation.js';

export type MigrateFlags = TranslateFlags & {
  fromVersion?: string;
  fromBranch?: string;
  upload?: boolean;
};

const createMigrateError = (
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

const noLegacyVersionError = createMigrateError(
  'No previous version of your messages was found to migrate from',
  'Pass the version your project was last translated at with --from-version, or run `gt migrate` in a project that ran `gt translate` before',
  [
    'gt.config.json has no _versionId, gt-lock.json has no entry for your messages, and the project has no version of them',
  ]
);

const createMigrateWarning = (whatHappened: string, fix?: string) =>
  createDiagnosticMessage({
    source: 'gt',
    severity: 'Warning',
    whatHappened,
    ...(fix && { fix }),
  });

const notUploadedWarning = createMigrateWarning(
  'The migrated translations were not uploaded',
  'Run `gt migrate` without --no-upload before `gt translate`, or `gt translate` translates every message whose hash changed'
);

const createLocalEditsWarning = (filePath: string) =>
  createMigrateWarning(
    `${filePath} has changes that were not uploaded and could not all be carried over, so it was not overwritten`,
    'Delete the file and run `gt migrate --no-upload` to write the migrated translations, then reapply your changes'
  );

const createReplacedEditsWarning = (filePaths: string[]) =>
  createDiagnosticMessage({
    source: 'gt',
    severity: 'Warning',
    whatHappened:
      'Unsaved edits in your translation files were replaced by the translations from the platform',
    why: 'Like `gt translate`, `gt migrate` keeps the platform translations unless you pass --save-local',
    details: filePaths,
  });

const noOutputWarning = createMigrateWarning(
  'No local translation file path is configured, so nothing was written',
  'Set files.gt.output in gt.config.json, or run `gt migrate` without --no-upload'
);

const notUploadedFailedWarning = createMigrateWarning(
  'The migrated translations were not uploaded',
  'Check the warnings above, then run `gt migrate` again before `gt translate`'
);

const unfinishedSeedError = createMigrateError(
  'The latest version on this branch is from an earlier `gt migrate` that did not finish',
  'Pass the version your project was translated at before with --from-version'
);

const createLegacySourceNotFoundError = (versionId: string) =>
  createMigrateError(
    `The previous version of your messages (${versionId}) was not found or could not be read`,
    'Check --from-version and --from-branch, and that the API key belongs to this project'
  );

export function resolveLegacyVersion(
  options: Pick<MigrateFlags, 'fromVersion' | 'fromBranch'>,
  settings: Settings
): LegacyVersion | undefined {
  const branchId = options.fromBranch ?? settings._branchId ?? undefined;
  if (options.fromVersion) {
    return { versionId: options.fromVersion, branchId };
  }
  // gt.config.json pins a version of its own branch only.
  if (
    settings._versionId &&
    (!options.fromBranch || options.fromBranch === settings._branchId)
  ) {
    return { versionId: settings._versionId, branchId };
  }
  const lockfile = readLockfile({ ...settings, _branchId: branchId });
  const entry = lockfile.entryMap.get(TEMPLATE_FILE_ID);
  if (!entry) return undefined;
  // A version 2 gt-lock.json records one branch, which --from-branch must name.
  if (options.fromBranch && !lockfile.originalV1) {
    const recordedBranchId =
      readLockfile({ ...settings, _branchId: undefined }).data.branchId ||
      settings._branchId;
    if (recordedBranchId !== options.fromBranch) return undefined;
  }
  return {
    versionId: entry.versionId,
    branchId: branchId ?? (lockfile.data.branchId || undefined),
  };
}

/** The latest version of the messages on a branch, or on the default branch. */
async function getBranchHead(
  project: Pick<ProjectHandle, 'queryFiles'>,
  branchId: string | null | undefined
): Promise<LegacyVersion | undefined> {
  const [head] = (
    await project.queryFiles([
      { fileId: TEMPLATE_FILE_ID, ...(branchId && { branchId }) },
    ])
  ).results;
  return head?.status === 'found' && head.versionId
    ? { versionId: head.versionId, branchId: head.branchId }
    : undefined;
}

/**
 * Carries the translations of the version a project was last translated at
 * to the hashes of its current messages, writes them to the local
 * translation files, and uploads them, so the next `gt translate` translates
 * only what could not be carried.
 */
export async function handleMigrate(
  options: MigrateFlags,
  settings: Settings,
  library: SupportedLibraries
): Promise<CatalogMigration | undefined> {
  if (!hasValidLocales(settings, { forApi: true })) return exitSync(1);
  if (!hasValidCredentials(settings)) return exitSync(1);

  const project = requireProject(settings);
  let legacyVersion: LegacyVersion | undefined;
  try {
    legacyVersion =
      resolveLegacyVersion(options, settings) ??
      (await getBranchHead(project, options.fromBranch ?? settings._branchId));
  } catch (error) {
    return logErrorAndExit(
      error instanceof UserAuthError
        ? error.message
        : workflowFailureMessage(
            'The latest version of your messages could not be looked up.',
            error
          )
    );
  }
  if (!legacyVersion) return logErrorAndExit(noLegacyVersionError);

  const { files } = await collectFiles(options, settings, library);
  const source = files.find((file) => file.fileId === TEMPLATE_FILE_ID);
  if (!source) {
    logger.info('No messages were found, so there is nothing to migrate.');
    return undefined;
  }
  if (legacyVersion.versionId === getSeedVersionId(source.versionId)) {
    return logErrorAndExit(unfinishedSeedError);
  }
  if (source.versionId === legacyVersion.versionId) {
    logger.info(
      `Version ${legacyVersion.versionId} is the current version of your messages, so there is nothing to migrate. If \`gt translate\` already ran on the migrated code, pass the version it was translated at before with --from-version.`
    );
    return undefined;
  }

  const spinner = logger.createSpinner('dots');
  spinner.start(`Downloading version ${legacyVersion.versionId}...`);
  let legacy: Awaited<ReturnType<typeof downloadLegacyCatalog>>;
  try {
    legacy = await downloadLegacyCatalog(
      project,
      legacyVersion,
      settings.locales
    );
  } catch (error) {
    spinner.stop();
    return logErrorAndExit(
      error instanceof UserAuthError
        ? error.message
        : workflowFailureMessage(
            `Version ${legacyVersion.versionId} could not be downloaded.`,
            error
          )
    );
  }
  if (!legacy) {
    spinner.stop();
    return logErrorAndExit(
      createLegacySourceNotFoundError(legacyVersion.versionId)
    );
  }

  spinner.stop(`Downloaded version ${legacyVersion.versionId}`);

  const saveLocal = settings.options?.saveLocal === true;
  const localEdits = saveLocal
    ? carryLocalEdits(
        settings,
        legacy,
        legacyVersion.versionId,
        readLockfile(settings).entryMap.get(TEMPLATE_FILE_ID)
      )
    : new Map<string, LocalEdits>();
  const entries = JSON.parse(source.content) as Record<string, unknown>;
  const migration = migrateCatalog(
    {
      entries,
      metadata: (source.formatMetadata ?? {}) as Record<
        string,
        CatalogEntryMetadata | undefined
      >,
    },
    legacy,
    settings.locales
  );
  logMigration(migration, Object.keys(entries).length);
  const carried = saveLocal
    ? findCarriedFiles(localEdits, migration)
    : undefined;

  if (options.dryRun) {
    logger.success('Dry run: nothing was written or uploaded.');
    return migration;
  }

  // An entry that kept its hash is reused from the previous version by `gt translate` anyway.
  if (
    !Object.values(migration.matches).some(
      (match) => match.kind === 'plain-text'
    )
  ) {
    logger.info(
      'No plain-text message changed its hash, so there is nothing to migrate.'
    );
    return migration;
  }

  if (
    Object.values(migration.locales).every(
      (result) => Object.keys(result.translations).length === 0
    )
  ) {
    logger.info(
      'No previous translation can be carried over, so there is nothing to write or upload.'
    );
    return migration;
  }

  // Each locale's translations, serialized once for both the upload and the file.
  const contents: Record<string, string> = Object.create(null);
  for (const [locale, result] of Object.entries(migration.locales)) {
    if (Object.keys(result.translations).length > 0) {
      contents[locale] = serializeTranslations(result.translations);
    }
  }

  if (options.upload === false) {
    if (!settings.files?.placeholderPaths.gt) {
      logger.warn(noOutputWarning);
      return migration;
    }
    const lockSettings = settings;
    const lockEntry = readLockfile(lockSettings).entryMap.get(TEMPLATE_FILE_ID);
    writeOrExit(lockSettings, source.versionId, contents, lockEntry, carried);
    logger.warn(notUploadedWarning);
    return migration;
  }

  let lockSettings: Settings;
  let lockEntry: DownloadedVersionEntry | undefined;
  try {
    const branchData = await new BranchStep(project, settings).run();
    if (!branchData) {
      return logErrorAndExit(
        createMigrateError(
          'The branch to upload to could not be resolved',
          'Check --branch, or run `gt migrate --no-upload`'
        )
      );
    }
    lockSettings = { ...settings, _branchId: branchData.currentBranch.id };
    lockEntry = readLockfile(lockSettings).entryMap.get(TEMPLATE_FILE_ID);
    const [current] = (
      await project.queryFiles([
        {
          fileId: source.fileId,
          versionId: source.versionId,
          branchId: branchData.currentBranch.id,
        },
      ])
    ).results;
    // A seed can no longer become the previous version of a version that exists.
    if (current?.status === 'found') {
      logger.info(
        'This version of your messages is already uploaded, so there is nothing to migrate. Run `gt translate` to translate it.'
      );
      return migration;
    }
    if (
      !(await uploadMigration({
        project,
        settings,
        branchData,
        source,
        contents,
      }))
    ) {
      logger.warn(notUploadedFailedWarning);
      return migration;
    }
  } catch (error) {
    return logErrorAndExit(
      error instanceof UserAuthError
        ? error.message
        : workflowFailureMessage(
            'The migrated translations could not be uploaded.',
            error
          )
    );
  }

  writeOrExit(lockSettings, source.versionId, contents, lockEntry, carried);
  logger.success(
    'Uploaded the migrated translations. Run `gt translate` to reuse them and translate the rest.'
  );
  return migration;
}

/** Writes the files, and stops with a diagnostic when a file cannot be written. */
function writeOrExit(
  settings: Settings,
  versionId: string,
  contents: Record<string, string>,
  lockEntry: DownloadedVersionEntry | undefined,
  carried: ReadonlyMap<string, string> | undefined
): void {
  try {
    writeTranslationFiles(settings, versionId, contents, lockEntry, carried);
  } catch (error) {
    logErrorAndExit(
      createMigrateError(
        'The migrated translations could not be written to your translation files',
        'Check that the files.gt.output directory is writable, then run `gt migrate --no-upload`',
        [formatDiagnosticErrorDetails(error) ?? String(error)]
      )
    );
  }
}

/** Whether a local translation file holds content gt-lock.json does not account for. */
function isEdited(
  local: string,
  recorded: { postProcessHash?: string } | undefined,
  content: string | undefined
): boolean {
  return recorded?.postProcessHash
    ? recorded.postProcessHash !== hashStringSync(local)
    : local !== content;
}

function getRecord(
  lockEntry: DownloadedVersionEntry | undefined,
  locale: string
): { postProcessHash?: string } | undefined {
  return lockEntry && Object.hasOwn(lockEntry.translations, locale)
    ? lockEntry.translations[locale]
    : undefined;
}

/**
 * Takes an edited local translation file of the previous version in place of
 * its downloaded translations, so the edits are migrated rather than lost. Returns, by
 * locale, the file as read and the previous hashes whose local value differs
 * from the download.
 */
function carryLocalEdits(
  settings: Settings,
  legacy: LegacyCatalog,
  legacyVersionId: string,
  lockEntry: DownloadedVersionEntry | undefined
): Map<string, LocalEdits> {
  const edits = new Map<string, LocalEdits>();
  const placeholderPaths = settings.files?.placeholderPaths;
  if (!placeholderPaths?.gt) return edits;
  for (const locale of settings.locales) {
    const filePath = resolveLocaleFiles(placeholderPaths, locale).gt;
    if (!filePath || !fs.existsSync(filePath)) continue;
    const local = fs.readFileSync(filePath, 'utf8');
    const downloaded = legacy.translations[locale];
    const previous = downloaded && serializeTranslations(downloaded);
    const recorded = getRecord(lockEntry, locale);
    if (local === previous) {
      edits.set(locale, { local, hashes: [] });
      continue;
    }
    // Only a file gt-lock.json records for the version being migrated holds edits to its translations.
    if (
      !recorded ||
      lockEntry?.versionId !== legacyVersionId ||
      !isEdited(local, recorded, previous)
    ) {
      continue;
    }
    const translations = parseGtJson(local);
    if (
      !translations ||
      !Object.keys(translations).every((hash) =>
        Object.hasOwn(legacy.source, hash)
      )
    ) {
      continue;
    }
    // Like `gt save-local`, the edited file replaces the stored translation, so removed values stay removed.
    legacy.translations[locale] = translations;
    edits.set(locale, {
      local,
      hashes: Object.keys(translations).filter(
        (hash) =>
          !downloaded ||
          !Object.hasOwn(downloaded, hash) ||
          JSON.stringify(downloaded[hash]) !==
            JSON.stringify(translations[hash])
      ),
    });
  }
  return edits;
}

type LocalEdits = { local: string; hashes: string[] };

/** By locale, the content of each local file the migration carried every edit of, so it can be replaced while unchanged. */
function findCarriedFiles(
  edits: Map<string, LocalEdits>,
  migration: CatalogMigration
): Map<string, string> {
  const currentHashes = new Map<string, string>();
  for (const [hash, match] of Object.entries(migration.matches)) {
    currentHashes.set(
      match.kind === 'plain-text' ? match.legacyHash : hash,
      hash
    );
  }
  const carried = new Map<string, string>();
  for (const [locale, { local, hashes }] of edits) {
    const translations = migration.locales[locale]?.translations ?? {};
    if (
      hashes.every((hash) => {
        const current = currentHashes.get(hash);
        return current !== undefined && Object.hasOwn(translations, current);
      })
    ) {
      carried.set(locale, local);
    }
  }
  return carried;
}

function logMigration(migration: CatalogMigration, total: number): void {
  const matched = Object.values(migration.matches);
  const plainText = matched.filter((m) => m.kind === 'plain-text').length;
  logger.info(
    [
      `${total} entries in your code:`,
      `  ${plainText} plain-text messages matched their previous ICU string`,
      `  ${matched.length - plainText} entries kept their hash`,
      `  ${migration.unmatched.length} entries are new or changed and need translation`,
    ].join('\n')
  );
  for (const [locale, result] of Object.entries(migration.locales)) {
    const count = Object.keys(result.translations).length;
    logger.info(
      `${locale}: ${count} of ${total} entries carried over` +
        (result.missing.length
          ? `, ${result.missing.length} matched without a previous translation`
          : '') +
        (result.rejected.length ? `, ${result.rejected.length} rejected` : '')
    );
    if (result.rejected.length) {
      logger.warn(
        createDiagnosticMessage({
          source: 'gt',
          severity: 'Warning',
          whatHappened: `${result.rejected.length} previous ${locale} translation(s) cannot be carried over, so they are translated again`,
          details: result.rejected.map(
            ({ hash, reason }) => `${hash}: ${reason}`
          ),
        })
      );
    }
  }
}

/**
 * Writes each locale's migrated translations as `gt translate` downloads
 * them, except a file gt-lock.json, as read before the upload, records for
 * the current version, and a file whose content gt-lock.json does not account for.
 */
function writeTranslationFiles(
  settings: Settings,
  versionId: string,
  contents: Record<string, string>,
  lockEntry: DownloadedVersionEntry | undefined,
  carried: ReadonlyMap<string, string> | undefined
): void {
  if (!settings.files?.placeholderPaths.gt) return;
  const written: string[] = [];
  const replaced: string[] = [];
  for (const [locale, content] of Object.entries(contents)) {
    const filePath = resolveLocaleFiles(
      settings.files.placeholderPaths,
      locale
    ).gt;
    if (!filePath) continue;
    const recorded = getRecord(lockEntry, locale);
    if (fs.existsSync(filePath)) {
      const local = fs.readFileSync(filePath, 'utf8');
      const read = carried?.get(locale);
      if (read === undefined && recorded && lockEntry?.versionId === versionId)
        continue;
      if (carried) {
        // A file gt-lock.json does not record may hold edits, such as to an earlier `gt migrate --no-upload`.
        if (
          read === undefined
            ? isEdited(local, recorded, content)
            : local !== read
        ) {
          logger.warn(createLocalEditsWarning(filePath));
          continue;
        }
      } else if (
        recorded?.postProcessHash
          ? recorded.postProcessHash !== hashStringSync(local)
          : // A file gt-lock.json does not record, such as one an earlier `gt migrate --no-upload` wrote, may hold edits.
            !recorded && local !== content
      ) {
        replaced.push(filePath);
      }
    }
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
    written.push(locale);
  }
  if (replaced.length > 0) logger.warn(createReplacedEditsWarning(replaced));
  // A rewritten file no longer holds the version gt-lock.json recorded for it, which `--save-local` would read as edits to that version.
  const lockfile = readLockfile(settings);
  const entry = lockfile.entryMap.get(TEMPLATE_FILE_ID);
  if (!entry || entry.versionId === versionId) return;
  const stale = written.filter((locale) =>
    Object.hasOwn(entry.translations, locale)
  );
  if (stale.length === 0) return;
  for (const locale of stale) delete entry.translations[locale];
  writeLockfile(lockfile.data, lockfile.originalV1);
}
