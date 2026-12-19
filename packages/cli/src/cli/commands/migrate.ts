import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { hasLogin, UserAuthError } from '@generaltranslation/auth';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import { credentialEnvNames } from 'generaltranslation/internal';
import { onAuthWarning } from '../../auth/warning.js';
import { workflowFailureMessage } from '../../console/index.js';
import { logger } from '../../console/logger.js';
import { exitSync, logErrorAndExit } from '../../console/logging.js';
import type {
  Settings,
  SupportedLibraries,
  TranslateFlags,
} from '../../types/index.js';
import { collectFiles } from '../../formats/files/collectFiles.js';
import { readLockfile } from '../../fs/config/downloadedVersions.js';
import { resolveLocaleFiles } from '../../fs/config/parseFilesConfig.js';
import type { FileToUpload, ProjectHandle } from 'generaltranslation';
import { requireProject } from '../../utils/api.js';
import { TEMPLATE_FILE_ID } from '../../utils/constants.js';
import { BranchStep } from '../../workflows/steps/BranchStep.js';
import {
  migrateCatalog,
  type CatalogEntryMetadata,
  type CatalogMigration,
  type LegacyTranslations,
  type LocalEdit,
} from '../../migrate/migrateCatalog.js';
import {
  downloadLegacyTranslations,
  parseGtJson,
  type LegacyVersion,
} from '../../migrate/downloadLegacyTranslations.js';
import {
  getSeedVersionId,
  serializeTranslations,
  uploadMigration,
} from '../../migrate/uploadMigration.js';
import {
  readLocalTranslations,
  writeLocalMigration,
} from '../../migrate/localTranslations.js';
import { hashStringSync } from '../../utils/hash.js';
import { hasValidLocales } from './utils/validation.js';

export type MigrateFlags = TranslateFlags & {
  local?: boolean;
  fromVersion?: string;
  fromBranch?: string;
};

const createMigrateError = (
  whatHappened: string,
  fix: string,
  details?: string | string[]
) =>
  createDiagnosticMessage({
    source: 'gt',
    severity: 'Error',
    whatHappened,
    fix,
    ...(details && { details }),
  });

const localMigrationRisk =
  'Use `gt migrate --local` only if you manage translations independently of General Translation. It uploads nothing, so your next `gt translate` or `gt stage` could retranslate everything';

const platformMigrationFix = `Run \`gt migrate\` with your project ID (\`${credentialEnvNames.projectId}\`). We strongly recommend using an API key (\`${credentialEnvNames.apiKey}\`), especially in CI. You can also sign in with \`gt login\``;

const missingCredentialsError = createDiagnosticMessage({
  source: 'gt',
  severity: 'Error',
  whatHappened: 'Cloud migration requires a project ID and authentication',
  fix: platformMigrationFix,
  wayOut: localMigrationRisk,
});

const invalidApiUrlError = createMigrateError(
  'The General Translation API URL is invalid',
  'Use a complete HTTP or HTTPS URL for GT_API_URL in your environment or baseUrl in gt.config.json'
);

const createLoginReadError = (error: unknown) =>
  createMigrateError(
    'The CLI could not read your saved login',
    'Check the permissions on the credentials file or provide an API key with --api-key',
    formatDiagnosticErrorDetails(error)
  );

const localMigrationWarning = createDiagnosticMessage({
  source: 'gt',
  severity: 'Warning',
  whatHappened: localMigrationRisk,
  fix: platformMigrationFix,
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

const createUncarriedEditsWarning = (filePath: string, count: number) =>
  createMigrateWarning(
    `${filePath} has ${count} edit(s) to messages that are translated again, so \`gt translate\` replaces them`,
    'Reapply them after `gt translate`'
  );

const unfinishedSeedError = createMigrateError(
  'The latest version on this branch is from an earlier `gt migrate` that did not finish',
  'Pass the version your project was translated at before with --from-version'
);

const createAmbiguousBranchError = (versionId: string, branches: string[]) =>
  createMigrateError(
    `gt-lock.json records version ${versionId} of your messages on several branches, which can hold different translations`,
    'Pass the branch to migrate from with --from-branch',
    branches
  );

const createUnreadableLocalFileError = (
  filePath: string,
  problem: string,
  details?: string[]
) =>
  createMigrateError(
    `${filePath} ${problem}, so its local edits cannot be migrated`,
    'Fix the file, or run `gt migrate --no-save-local` to migrate the translations saved in the cloud instead',
    details
  );

const createNoLegacyTranslationsError = (versionId: string) =>
  createMigrateError(
    `No translations of the previous version of your messages (${versionId}) were found`,
    'Check --from-version and --from-branch, and that the API key belongs to this project'
  );

export function resolveLegacyVersion(
  options: Pick<MigrateFlags, 'fromVersion' | 'fromBranch'>,
  settings: Settings
): LegacyVersion | undefined {
  const branchId = options.fromBranch ?? settings._branchId ?? undefined;
  if (options.fromVersion) {
    return {
      versionId: options.fromVersion,
      branchId: branchId ?? findRecordedBranch(settings, options.fromVersion),
    };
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

/** The branch gt-lock.json records a version of the messages on, and stops when it records it on several. */
function findRecordedBranch(
  settings: Settings,
  versionId: string
): string | undefined {
  const { data, originalV1 } = readLockfile({
    ...settings,
    _branchId: undefined,
  });
  if (originalV1) {
    const branches = Object.keys(originalV1.entries).filter((branch) =>
      Object.hasOwn(
        originalV1.entries[branch]?.[TEMPLATE_FILE_ID] ?? {},
        versionId
      )
    );
    if (branches.length > 1) {
      return logErrorAndExit(createAmbiguousBranchError(versionId, branches));
    }
    return branches[0];
  }
  return data.entries.some(
    (entry) =>
      entry.fileId === TEMPLATE_FILE_ID && entry.versionId === versionId
  )
    ? data.branchId || undefined
    : undefined;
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
 * to the hashes of its current messages and uploads them, so the next
 * `gt translate` translates only what could not be carried and downloads the
 * translation files. With `--local`, it migrates the files in place.
 */
export async function handleMigrate(
  options: MigrateFlags,
  settings: Settings,
  library: SupportedLibraries
): Promise<CatalogMigration | undefined> {
  if (options.local) {
    if (!hasValidLocales(settings)) return exitSync(1);
    if (
      settings.projectId ||
      settings.apiKey ||
      settings.runtimeCredentials.hasApiKey
    ) {
      logger.warn(localMigrationWarning);
    }
    return migrateLocalFiles(options, settings, library);
  }
  if (!settings.projectId) return logErrorAndExit(missingCredentialsError);
  if (
    !/^https?:\/\//i.test(settings.baseUrl) ||
    !URL.canParse(settings.baseUrl)
  ) {
    return logErrorAndExit(invalidApiUrlError);
  }
  if (!settings.apiKey) {
    const signedIn = await hasLogin({
      baseUrl: settings.baseUrl,
      onWarning: onAuthWarning,
    }).catch((error: unknown) => logErrorAndExit(createLoginReadError(error)));
    if (!signedIn) return logErrorAndExit(missingCredentialsError);
  }
  if (!hasValidLocales(settings, { forApi: true })) return exitSync(1);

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
  let legacy: LegacyTranslations;
  try {
    const download = await downloadLegacyTranslations(
      project,
      legacyVersion,
      settings.locales
    );
    legacy = download.translations;
    // Without a branch, the API reads the default one.
    legacyVersion = {
      ...legacyVersion,
      branchId: legacyVersion.branchId ?? download.branchId,
    };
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
  spinner.stop(`Downloaded version ${legacyVersion.versionId}`);

  const localEdits =
    settings.options?.saveLocal === true
      ? carryLocalEdits(settings, legacy, legacyVersion)
      : [];
  if (Object.keys(legacy).length === 0) {
    return logErrorAndExit(
      createNoLegacyTranslationsError(legacyVersion.versionId)
    );
  }
  const current = toCurrentCatalog(source);
  const migration = migrateCatalog(
    current,
    legacy,
    settings.locales,
    new Map(localEdits.map(({ locale, edits }) => [locale, new Map(edits)])),
    false
  );
  logMigration(migration, Object.keys(current.entries).length);
  warnUncarriedEdits(localEdits, migration);

  if (options.dryRun) {
    logger.success('Dry run: nothing was uploaded.');
    return migration;
  }

  // An entry that kept its hash is reused from the previous version by `gt translate` anyway, unless a local file edited it.
  if (
    Object.values(migration.matches).every(
      (match) => match.kind === 'same-hash'
    ) &&
    !carriesLocalEdit(localEdits, migration, current.entries)
  ) {
    logger.info(
      'No message or <T> changed its hash, so there is nothing to migrate.'
    );
    return migration;
  }

  if (
    Object.values(migration.locales).every(
      (result) => Object.keys(result.translations).length === 0
    )
  ) {
    logger.info(
      'No previous translation can be carried over, so there is nothing to upload.'
    );
    return migration;
  }

  const contents: Record<string, string> = Object.create(null);
  for (const [locale, result] of Object.entries(migration.locales)) {
    if (Object.keys(result.translations).length > 0) {
      contents[locale] = serializeTranslations(result.translations);
    }
  }

  try {
    const branchData = await new BranchStep(project, settings).run();
    if (!branchData) {
      return logErrorAndExit(
        createMigrateError(
          'The branch to upload to could not be resolved',
          'Check --branch'
        )
      );
    }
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
        'This version of your messages is already uploaded, so there is nothing to migrate. Run `gt translate` if it is not translated yet.'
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

  logger.success(
    'Uploaded the migrated translations. Run `gt translate` to reuse them and translate the rest.'
  );
  return migration;
}

/** Carries the translations in the files at `files.gt.output` to the hashes of the current messages, in the same files. */
async function migrateLocalFiles(
  options: MigrateFlags,
  settings: Settings,
  library: SupportedLibraries
): Promise<CatalogMigration | undefined> {
  const { legacy, files: localFiles } = readLocalTranslations(settings);
  if (Object.keys(localFiles).length === 0) {
    logger.info(
      'No translation file was found at files.gt.output, so there is nothing to migrate.'
    );
    return undefined;
  }
  const { files } = await collectFiles(options, settings, library);
  const source = files.find((file) => file.fileId === TEMPLATE_FILE_ID);
  if (!source) {
    logger.info('No messages were found, so there is nothing to migrate.');
    return undefined;
  }
  const current = toCurrentCatalog(source);
  const migration = migrateCatalog(
    current,
    legacy,
    settings.locales,
    new Map(),
    true
  );
  logMigration(migration, Object.keys(current.entries).length);

  const written = await writeLocalMigration(
    localFiles,
    migration,
    current.entries,
    options.dryRun === true
  );
  const changed = written.changed.map((filePath) =>
    path.relative(process.cwd(), filePath)
  );
  if (options.dryRun) {
    logger.success(
      changed.length > 0
        ? `Dry run: would write ${changed.join(', ')}.`
        : 'Dry run: no translation file would change.'
    );
    return migration;
  }
  if (changed.length === 0) {
    if (written.skipped.length === 0) {
      logger.info(
        'Every translation file already holds the translations that can be carried over, so nothing was written.'
      );
    }
    return migration;
  }
  logger.success(
    `Wrote the migrated translations to ${changed.join(', ')}. Run \`gt generate\` to remove the previous hashes and add the messages that still need translation.`
  );
  return migration;
}

function toCurrentCatalog(source: FileToUpload) {
  return {
    entries: JSON.parse(source.content) as Record<string, unknown>,
    metadata: (source.formatMetadata ?? {}) as Record<
      string,
      CatalogEntryMetadata | undefined
    >,
  };
}

type LocalEdits = {
  locale: string;
  filePath: string;
  edits: [string, LocalEdit][];
};

/**
 * Takes an edited local translation file of the previous version in place of
 * its downloaded translations, like `gt save-local`, so the edits are migrated
 * rather than lost. Returns each edited file and the previous hashes whose
 * local value differs from the download.
 */
function carryLocalEdits(
  settings: Settings,
  legacy: LegacyTranslations,
  { versionId: legacyVersionId, branchId }: LegacyVersion
): LocalEdits[] {
  const legacyBranchId = branchId ?? settings._branchId;
  const lockfile = readLockfile({ ...settings, _branchId: legacyBranchId });
  // Reading a version 1 gt-lock.json without a branch takes its first, and a version 2 one records one branch, which reading it for another replaces.
  const recordsLegacyBranch =
    legacyBranchId !== undefined &&
    (lockfile.originalV1 !== null ||
      readLockfile({ ...settings, _branchId: undefined }).data.branchId ===
        legacyBranchId);
  const edits: LocalEdits[] = [];
  const placeholderPaths = settings.files?.placeholderPaths;
  if (!placeholderPaths?.gt) return edits;
  const lockEntry = lockfile.entryMap.get(TEMPLATE_FILE_ID);
  // Only a file gt-lock.json records for the version being migrated, on the branch it was read from, holds edits to its translations.
  if (lockEntry?.versionId !== legacyVersionId || !recordsLegacyBranch) {
    return edits;
  }
  const downloads = getRecordedDownloads(lockfile);
  for (const locale of settings.locales) {
    const filePath = resolveLocaleFiles(placeholderPaths, locale).gt;
    if (
      !filePath ||
      !Object.hasOwn(lockEntry.translations, locale) ||
      !fs.existsSync(filePath)
    ) {
      continue;
    }
    const local = fs.readFileSync(filePath, 'utf8');
    const downloaded = legacy[locale];
    const localHash = hashStringSync(local);
    // A file as gt translate downloaded it, for any branch or version, holds no edits.
    if (
      downloads.has(`${locale}:${localHash}`) ||
      (downloaded && local === serializeTranslations(downloaded))
    ) {
      // The download of this very version stands in for one that failed.
      if (
        !downloaded &&
        lockEntry.translations[locale]?.postProcessHash === localHash
      ) {
        legacy[locale] = parseGtJson(local);
      }
      continue;
    }
    // --save-local asked for these edits, and once the migration is uploaded a rerun cannot carry them.
    let translations: Record<string, unknown>;
    try {
      translations = parseGtJson(local);
    } catch (error) {
      const details = formatDiagnosticErrorDetails(error);
      return logErrorAndExit(
        createUnreadableLocalFileError(
          filePath,
          'is not valid JSON',
          details ? [details] : undefined
        )
      );
    }
    if (
      typeof translations !== 'object' ||
      translations === null ||
      Array.isArray(translations)
    ) {
      return logErrorAndExit(
        createUnreadableLocalFileError(
          filePath,
          'does not hold translations by hash'
        )
      );
    }
    legacy[locale] = translations;
    edits.push({
      locale,
      filePath,
      edits: Object.keys(translations).flatMap((hash): [string, LocalEdit][] =>
        !downloaded || !Object.hasOwn(downloaded, hash)
          ? [[hash, 'added']]
          : JSON.stringify(downloaded[hash]) !==
              JSON.stringify(translations[hash])
            ? [[hash, 'changed']]
            : []
      ),
    });
  }
  return edits;
}

/** `${locale}:${hash}` of every translation file of your messages that gt-lock.json records, on any branch and version. */
function getRecordedDownloads(
  lockfile: ReturnType<typeof readLockfile>
): Set<string> {
  const downloads = new Set<string>();
  const add = (locale: string, hash: string | undefined) => {
    if (hash) downloads.add(`${locale}:${hash}`);
  };
  for (const files of Object.values(lockfile.originalV1?.entries ?? {})) {
    for (const versions of Object.values(files[TEMPLATE_FILE_ID] ?? {})) {
      for (const [locale, record] of Object.entries(versions)) {
        add(locale, record.postProcessHash);
      }
    }
  }
  for (const entry of lockfile.data.entries) {
    if (entry.fileId !== TEMPLATE_FILE_ID) continue;
    for (const [locale, record] of Object.entries(entry.translations)) {
      add(locale, record.postProcessHash);
    }
  }
  return downloads;
}

/** Whether the migration carries a local edit under its current hash, which the previous version on the platform lacks. */
function carriesLocalEdit(
  localEdits: LocalEdits[],
  migration: CatalogMigration,
  entries: Record<string, unknown>
): boolean {
  return localEdits.some(({ locale, edits }) => {
    const translations = migration.locales[locale]?.translations ?? {};
    // `gt generate` writes the source text under a key it adds, which is no edit.
    return edits.some(
      ([hash, edit]) =>
        Object.hasOwn(translations, hash) &&
        (edit === 'changed' ||
          !isDeepStrictEqual(translations[hash], entries[hash]))
    );
  });
}

/** Warns about each edited file with edits the migration could not carry. */
function warnUncarriedEdits(
  edits: LocalEdits[],
  migration: CatalogMigration
): void {
  for (const { locale, filePath } of edits) {
    const uncarried = migration.locales[locale]?.uncarriedEdits.length ?? 0;
    if (uncarried > 0) {
      logger.warn(createUncarriedEditsWarning(filePath, uncarried));
    }
  }
}

function logMigration(migration: CatalogMigration, total: number): void {
  const matched = Object.values(migration.matches);
  const plainText = matched.filter((m) => m.kind === 'plain-text').length;
  const icuStrings = matched.filter((m) => m.kind === 'icu-string').length;
  const jsx = matched.filter((m) => m.kind === 'jsx').length;
  logger.info(
    [
      `${total} entries in your code:`,
      `  ${plainText} plain-text messages matched their previous ICU or STRING message`,
      `  ${icuStrings} messages with variables matched their previous ICU string`,
      `  ${jsx} <T> entries matched their previous variable names`,
      `  ${matched.length - plainText - icuStrings - jsx} entries kept their hash`,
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
          whatHappened: `${result.rejected.length} previous ${locale} translation(s) cannot be carried over`,
          details: result.rejected.map(
            ({ hash, reason }) => `${hash}: ${reason}`
          ),
        })
      );
    }
  }
}
