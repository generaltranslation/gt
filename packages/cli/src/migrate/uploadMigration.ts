import type { FileToUpload, ProjectHandle } from 'generaltranslation';
import { logger } from '../console/logger.js';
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
  | { kind: 'existing'; locales: string[] };

/**
 * The version a partly translated migration is uploaded under first, so the
 * current version can reuse its translations: one per current version.
 */
export function getSeedVersionId(versionId: string): string {
  return hashStringSync(`gt-migrate-seed:${versionId}`);
}

/**
 * Uploads the current GTJSON source and the migrated translations, so
 * `gt translate` translates only what could not be carried.
 *
 * A translation upload completes its locale, and a completed locale is never
 * sent for translation. So a locale whose migration is incomplete is uploaded
 * only under a seed version, uploaded first: the current version is uploaded
 * after it, takes it as its previous version, and reuses its translations
 * when `gt translate` translates the rest.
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
  const sourceSteps = new UploadSourcesStep(project, settings);
  const translationSteps = new UploadTranslationsStep(project, settings);
  const translationFiles = (versionId: string, locales: string[]) =>
    locales.map(
      (locale): FileToUpload => ({
        fileName: source.fileName,
        fileFormat: source.fileFormat,
        fileId: source.fileId,
        versionId,
        branchId,
        locale,
        content: JSON.stringify(translations[locale]),
      })
    );
  const uploadCompleteLocales = async () => {
    if (completeLocales.length === 0) return;
    await translationSteps.run({
      files: [
        {
          source: { ...source, branchId },
          translations: translationFiles(source.versionId, completeLocales),
        },
      ],
    });
  };

  const [existing] = (
    await project.queryFiles([
      { fileId: source.fileId, versionId: source.versionId, branchId },
    ])
  ).results;
  if (existing?.status === 'found' || existing?.status === 'pending') {
    // The current version cannot take a seed as its previous version anymore.
    logger.warn(
      'This version of your messages was already uploaded, so only fully migrated locales are uploaded. Run `gt migrate` before the first `gt translate` of the migrated code to reuse every translation.'
    );
    await uploadCompleteLocales();
    return { kind: 'existing', locales: completeLocales };
  }

  const partLocales = Object.keys(translations).filter(
    (locale) =>
      !completeLocales.includes(locale) &&
      Object.keys(translations[locale]).length > 0
  );
  if (partLocales.length === 0) {
    await sourceSteps.run({ files: [source], branchData });
    await uploadCompleteLocales();
    return { kind: 'direct', locales: completeLocales };
  }

  const seedVersionId = getSeedVersionId(source.versionId);
  const seed = { ...source, versionId: seedVersionId };
  const seedLocales = [...completeLocales, ...partLocales];
  await sourceSteps.run({ files: [seed], branchData });
  // Uploaded without the lockfile: it records one version per file, and the
  // seed's must not stand in for the current version's.
  const response = await project.uploadTranslations([
    {
      source: { ...seed, branchId },
      translations: translationFiles(seedVersionId, seedLocales),
    },
  ]);
  const failed = response.results.filter(
    (result) => result.status !== 'succeeded'
  );
  if (failed.length > 0) {
    logger.warn(
      `${failed.length} migrated translation file(s) could not be uploaded`
    );
    recordWarning(
      'failed_upload',
      source.fileName,
      `${failed.length} migrated translation file(s) could not be uploaded, so their locales are translated in full`
    );
  }
  await sourceSteps.run({ files: [source], branchData });
  await uploadCompleteLocales();
  return { kind: 'seed', seedVersionId, locales: seedLocales };
}
