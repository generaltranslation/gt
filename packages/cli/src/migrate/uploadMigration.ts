import type { FileToUpload, ProjectHandle } from 'generaltranslation';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { logger } from '../console/logger.js';
import { sortJsonString } from '../fs/sortedJson.js';
import { recordWarning } from '../state/translateWarnings.js';
import type { BranchData } from '../types/branch.js';
import type { Settings } from '../types/index.js';
import { hashStringSync } from '../utils/hash.js';
import { UploadSourcesStep } from '../workflows/steps/UploadSourcesStep.js';
import { UploadTranslationsStep } from '../workflows/steps/UploadTranslationsStep.js';

export type MigrationUploadClient = Pick<
  ProjectHandle,
  | 'queryFiles'
  | 'listBranchFiles'
  | 'moveFiles'
  | 'uploadSourceFiles'
  | 'syncDefaultLocale'
  | 'uploadTranslations'
>;

export type MigrationUploadPlan =
  | { kind: 'direct'; locales: string[] }
  | { kind: 'seed'; seedVersionId: string; locales: string[] }
  | { kind: 'failed' };

const createSeedFailedWarning = (details: string[]) =>
  createDiagnosticMessage({
    source: 'gt',
    severity: 'Warning',
    whatHappened:
      'The migrated translations could not be uploaded, so the new version of your messages was not uploaded either',
    fix: 'Run `gt migrate` again before `gt translate`, or `gt translate` translates every entry whose hash changed',
    ...(details.length > 0 && { details }),
  });

/** The version a partly migrated locale is uploaded under, one per current version. */
export function getSeedVersionId(versionId: string): string {
  return hashStringSync(`gt-migrate-seed:${versionId}`);
}

/** The content of a translation file, as `gt migrate` and `gt translate` write it locally. */
export function serializeTranslations(
  translations: Record<string, unknown>
): string {
  return sortJsonString(JSON.stringify(translations));
}

/**
 * Uploads the current GTJSON source and the migrated translations. A
 * translation upload completes its locale, so a partly migrated locale is
 * uploaded only under a seed version that the current version then follows.
 */
export async function uploadMigration({
  project,
  settings,
  branchData,
  source,
  translations,
  completeLocales,
}: {
  project: MigrationUploadClient;
  settings: Settings;
  branchData: BranchData;
  source: FileToUpload;
  /** Migrated translations by locale, then hash. */
  translations: Record<string, Record<string, unknown>>;
  /** Locales whose every entry has a translation. */
  completeLocales: string[];
}): Promise<MigrationUploadPlan> {
  const branchId = branchData.currentBranch.id;
  const translationFiles = (versionId: string, locales: string[]) =>
    locales.map(
      (locale): FileToUpload => ({
        fileName: source.fileName,
        fileFormat: source.fileFormat,
        fileId: source.fileId,
        versionId,
        branchId,
        locale,
        content: serializeTranslations(translations[locale]),
      })
    );

  const partLocales = Object.keys(translations).filter(
    (locale) =>
      !completeLocales.includes(locale) &&
      Object.keys(translations[locale]).length > 0
  );
  let seedVersionId: string | undefined;
  if (partLocales.length > 0) {
    seedVersionId = getSeedVersionId(source.versionId);
    const seed = { ...source, versionId: seedVersionId, branchId };
    // Uploaded even when it exists, so the seed is the branch head that the
    // current version takes as its previous version.
    const seedSource = await project.uploadSourceFiles(
      [
        {
          source: {
            ...seed,
            locale: settings.defaultLocale,
            incomingBranchId: branchData.incomingBranch?.id,
            checkedOutBranchId: branchData.checkedOutBranch?.id,
          },
        },
      ],
      { sourceLocale: settings.defaultLocale }
    );
    const failedSource = seedSource.results.filter(
      (result) => result.status !== 'succeeded'
    );
    // Uploaded without the lockfile: it records one version per file, and the
    // seed's must not stand in for the current version's.
    const seedTranslations =
      failedSource.length > 0
        ? undefined
        : await project.uploadTranslations([
            {
              source: seed,
              translations: translationFiles(seedVersionId, partLocales),
            },
          ]);
    const failed = [
      ...failedSource,
      ...(seedTranslations?.results.filter(
        (result) => result.status !== 'succeeded'
      ) ?? []),
    ];
    if (failed.length > 0) {
      const details = failed
        .map((result) =>
          'error' in result && result.error ? String(result.error) : ''
        )
        .filter(Boolean);
      logger.warn(createSeedFailedWarning(details));
      recordWarning(
        'failed_upload',
        source.fileName,
        details.join('; ') || 'the migrated translations could not be uploaded'
      );
      return { kind: 'failed' };
    }
  }

  const uploaded = await new UploadSourcesStep(project, settings).run({
    files: [source],
    branchData,
  });
  if (!uploaded.some((file) => file.versionId === source.versionId)) {
    return { kind: 'failed' };
  }
  if (completeLocales.length > 0) {
    // gt-lock.json records the branch the translations were uploaded to.
    await new UploadTranslationsStep(project, {
      ...settings,
      _branchId: branchId,
    }).run({
      files: [
        {
          source: { ...source, branchId },
          translations: translationFiles(source.versionId, completeLocales),
        },
      ],
    });
  }
  return seedVersionId
    ? { kind: 'seed', seedVersionId, locales: partLocales }
    : { kind: 'direct', locales: completeLocales };
}

/**
 * Uploads the complete locales the current version does not have yet, so a
 * run that stopped after the current source can finish without replacing
 * translations the platform already holds.
 */
export async function uploadMissingLocales({
  project,
  settings,
  branchData,
  source,
  translations,
  completeLocales,
}: Parameters<typeof uploadMigration>[0]): Promise<string[]> {
  if (completeLocales.length === 0) return [];
  const branchId = branchData.currentBranch.id;
  const { results } = await project.queryFiles(
    completeLocales.map((locale) => ({
      fileId: source.fileId,
      versionId: source.versionId,
      branchId,
      locale,
    }))
  );
  const missing = completeLocales.filter(
    (_locale, index) => results[index]?.status === 'not_found'
  );
  if (missing.length === 0) return [];
  await new UploadTranslationsStep(project, {
    ...settings,
    _branchId: branchId,
  }).run({
    files: [
      {
        source: { ...source, branchId },
        translations: missing.map(
          (locale): FileToUpload => ({
            fileName: source.fileName,
            fileFormat: source.fileFormat,
            fileId: source.fileId,
            versionId: source.versionId,
            branchId,
            locale,
            content: serializeTranslations(translations[locale]),
          })
        ),
      },
    ],
  });
  return missing;
}
