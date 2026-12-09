import fs from 'node:fs';
import path from 'node:path';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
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
import { sortJsonString } from '../../fs/sortedJson.js';
import { requireProject } from '../../utils/api.js';
import { TEMPLATE_FILE_ID } from '../../utils/constants.js';
import { BranchStep } from '../../workflows/steps/BranchStep.js';
import {
  migrateCatalog,
  type CatalogEntryMetadata,
  type CatalogMigration,
} from '../../migrate/migrateCatalog.js';
import {
  downloadLegacyCatalog,
  type LegacyVersion,
} from '../../migrate/downloadLegacyCatalog.js';
import { uploadMigration } from '../../migrate/uploadMigration.js';
import { hasValidCredentials, hasValidLocales } from './utils/validation.js';
import { getWarnings } from '../../state/translateWarnings.js';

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
    'gt.config.json has no _versionId and gt-lock.json has no entry for your messages',
  ]
);

const createLegacySourceNotFoundError = (versionId: string) =>
  createMigrateError(
    `The previous version of your messages (${versionId}) was not found`,
    'Check --from-version and --from-branch, and that the API key belongs to this project'
  );

/**
 * The version to migrate from: --from-version, else the version
 * `gt translate` last pinned in gt.config.json, else the one gt-lock.json
 * recorded for the messages.
 */
export function resolveLegacyVersion(
  options: Pick<MigrateFlags, 'fromVersion' | 'fromBranch'>,
  settings: Settings
): LegacyVersion | undefined {
  const branchId = options.fromBranch ?? settings._branchId ?? undefined;
  if (options.fromVersion) {
    return { versionId: options.fromVersion, branchId };
  }
  if (settings._versionId) {
    return { versionId: settings._versionId, branchId };
  }
  const lockfile = readLockfile(settings);
  const entry = lockfile.entryMap.get(TEMPLATE_FILE_ID);
  if (!entry) return undefined;
  return {
    versionId: entry.versionId,
    branchId: branchId ?? (lockfile.data.branchId || undefined),
  };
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

  const legacyVersion = resolveLegacyVersion(options, settings);
  if (!legacyVersion) return logErrorAndExit(noLegacyVersionError);

  const { files } = await collectFiles(options, settings, library);
  const source = files.find((file) => file.fileId === TEMPLATE_FILE_ID);
  if (!source) {
    logger.info('No messages were found, so there is nothing to migrate.');
    return undefined;
  }
  if (source.versionId === legacyVersion.versionId) {
    logger.info(
      'Your messages have not changed since this version was translated, so there is nothing to migrate.'
    );
    return undefined;
  }

  const project = requireProject(settings);
  const spinner = logger.createSpinner('dots');
  spinner.start(`Downloading version ${legacyVersion.versionId}...`);
  const legacy = await downloadLegacyCatalog(
    project,
    legacyVersion,
    settings.locales
  );
  spinner.stop(`Downloaded version ${legacyVersion.versionId}`);
  if (!legacy) {
    return logErrorAndExit(
      createLegacySourceNotFoundError(legacyVersion.versionId)
    );
  }

  const migration = migrateCatalog(
    {
      entries: JSON.parse(source.content) as Record<string, unknown>,
      metadata: (source.formatMetadata ?? {}) as Record<
        string,
        CatalogEntryMetadata | undefined
      >,
    },
    legacy,
    settings.locales
  );
  logMigration(migration, Object.keys(JSON.parse(source.content)).length);

  if (options.dryRun) {
    logger.success('Dry run: nothing was written or uploaded.');
    return migration;
  }

  writeTranslationFiles(settings, migration);

  if (options.upload === false) {
    logger.warn(
      'The migrated translations were not uploaded, so `gt translate` translates every message whose hash changed.'
    );
    return migration;
  }

  const branchData = await new BranchStep(project, settings).run();
  if (!branchData) {
    return logErrorAndExit(
      createMigrateError(
        'The branch to upload to could not be resolved',
        'Check --branch, or run `gt migrate --no-upload`'
      )
    );
  }
  const translations = Object.fromEntries(
    Object.entries(migration.locales).map(([locale, result]) => [
      locale,
      result.translations,
    ])
  );
  const plan = await uploadMigration({
    project,
    settings,
    branchData,
    source,
    translations,
    completeLocales: Object.entries(migration.locales)
      .filter(([, result]) => result.complete)
      .map(([locale]) => locale),
  });
  if (getWarnings().some((warning) => warning.category === 'failed_upload')) {
    logger.warn(
      'Some migrated translations were not uploaded, so `gt translate` translates their locales in full. See the warnings below.'
    );
  } else {
    logger.success(
      plan.kind === 'seed'
        ? `Uploaded the migrated translations. Run \`gt translate\` to translate the ${migration.unmatched.length} message(s) that could not be migrated.`
        : 'Uploaded the migrated translations. Run `gt translate` to finish.'
    );
  }
  return migration;
}

function logMigration(migration: CatalogMigration, total: number): void {
  const matched = Object.values(migration.matches);
  const plainText = matched.filter((m) => m.kind === 'plain-text').length;
  logger.info(
    [
      `${total} message(s) in your code:`,
      `  ${plainText} plain-text message(s) matched their previous hash`,
      `  ${matched.length - plainText} message(s) kept their hash`,
      `  ${migration.unmatched.length} message(s) are new or changed and need translation`,
    ].join('\n')
  );
  for (const [locale, result] of Object.entries(migration.locales)) {
    const count = Object.keys(result.translations).length;
    logger.info(
      `${locale}: ${count} of ${total} translated` +
        (result.missing.length
          ? `, ${result.missing.length} missing a previous translation`
          : '') +
        (result.rejected.length
          ? `, ${result.rejected.length} previous translation(s) not usable`
          : '')
    );
    for (const { hash, reason } of result.rejected) {
      logger.debug(`${locale} ${hash}: ${reason}`);
    }
  }
}

/** Writes each locale's migrated translations as `gt translate` downloads them. */
function writeTranslationFiles(
  settings: Settings,
  migration: CatalogMigration
): void {
  if (!settings.files?.placeholderPaths.gt) return;
  for (const [locale, result] of Object.entries(migration.locales)) {
    const filePath = resolveLocaleFiles(
      settings.files.placeholderPaths,
      locale
    ).gt;
    if (!filePath || Object.keys(result.translations).length === 0) continue;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(
      filePath,
      sortJsonString(JSON.stringify(result.translations))
    );
  }
}
