import type { FileToUpload, ProjectHandle } from 'generaltranslation';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { logger } from '../console/logger.js';
import { sortJsonString } from '../fs/sortedJson.js';
import { recordWarning } from '../state/translateWarnings.js';
import type { BranchData } from '../types/branch.js';
import type { Settings } from '../types/index.js';
import { hashStringSync } from '../utils/hash.js';

export type MigrationUploadClient = Pick<
  ProjectHandle,
  'queryFiles' | 'uploadSourceFiles' | 'uploadTranslations'
>;

export type MigrationUpload = {
  project: MigrationUploadClient;
  settings: Pick<Settings, 'defaultLocale'>;
  branchData: BranchData;
  source: FileToUpload;
  /** Each locale's migrated translations, serialized as they are written locally. */
  contents: Record<string, string>;
  /** Locales whose every entry has a translation. */
  completeLocales: string[];
};

export type MigrationUploadPlan =
  | { kind: 'direct'; locales: string[] }
  | { kind: 'seed'; seedVersionId: string; locales: string[] }
  | { kind: 'failed' };

const createUploadFailedWarning = (details: string[]) =>
  createDiagnosticMessage({
    source: 'gt',
    severity: 'Warning',
    whatHappened: 'The migrated translations could not be uploaded',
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

function failures(results: { status: string; error?: unknown }[]): string[] {
  return results
    .filter((result) => result.status !== 'succeeded')
    .map((result) => (result.error ? String(result.error) : ''));
}

/** The locales whose upload did not succeed, from results in request order. */
function failedLocales(
  locales: string[],
  results: { status: string }[]
): string[] {
  return locales.filter(
    (_locale, index) => results[index]?.status !== 'succeeded'
  );
}

function reportFailures(fileName: string, details: string[]): void {
  const reasons = details.filter(Boolean);
  logger.warn(createUploadFailedWarning(reasons));
  recordWarning(
    'failed_upload',
    fileName,
    reasons.join('; ') || 'the migrated translations could not be uploaded'
  );
}

/** Uploads a source even when it exists, so it becomes the branch head. */
async function uploadSource(
  { project, settings, branchData }: MigrationUpload,
  source: FileToUpload
): Promise<string[]> {
  const { results } = await project.uploadSourceFiles(
    [
      {
        source: {
          ...source,
          branchId: branchData.currentBranch.id,
          locale: settings.defaultLocale,
          incomingBranchId: branchData.incomingBranch?.id,
          checkedOutBranchId: branchData.checkedOutBranch?.id,
        },
      },
    ],
    { sourceLocale: settings.defaultLocale }
  );
  return failures(results);
}

/** Uploads translations without gt-lock.json: `gt translate` downloads the current version itself. */
async function uploadTranslations(
  { project, source, contents, branchData }: MigrationUpload,
  versionId: string,
  locales: string[]
): Promise<string[]> {
  const branchId = branchData.currentBranch.id;
  const { results } = await project.uploadTranslations([
    {
      source: { ...source, versionId, branchId },
      translations: locales.map((locale) => ({
        fileName: source.fileName,
        fileFormat: source.fileFormat,
        fileId: source.fileId,
        versionId,
        branchId,
        locale,
        content: contents[locale],
      })),
    },
  ]);
  return failures(results);
}

/**
 * Uploads the current GTJSON source and the migrated translations. A
 * translation upload completes its locale, so a partly migrated locale is
 * uploaded only under a seed version that the current version then follows.
 */
export async function uploadMigration(
  upload: MigrationUpload
): Promise<MigrationUploadPlan> {
  const { source, contents, completeLocales } = upload;
  const partLocales = Object.keys(contents).filter(
    (locale) => !completeLocales.includes(locale)
  );
  let seedVersionId: string | undefined;
  if (partLocales.length > 0) {
    seedVersionId = getSeedVersionId(source.versionId);
    const seed = { ...source, versionId: seedVersionId };
    let failed = await uploadSource(upload, seed);
    if (failed.length === 0) {
      failed = await uploadTranslations(upload, seedVersionId, partLocales);
    }
    if (failed.length > 0) {
      reportFailures(source.fileName, failed);
      return { kind: 'failed' };
    }
  }

  // Uploaded even when it exists, so the current version follows the seed and ends as the branch head.
  const failedSource = await uploadSource(upload, source);
  if (failedSource.length > 0) {
    reportFailures(source.fileName, failedSource);
    return { kind: 'failed' };
  }
  if (completeLocales.length > 0) {
    const failed = await uploadTranslations(
      upload,
      source.versionId,
      completeLocales
    );
    if (failed.length > 0) {
      reportFailures(source.fileName, failed);
      return { kind: 'failed' };
    }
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
export async function uploadMissingLocales(
  upload: MigrationUpload
): Promise<string[]> {
  const { project, source, completeLocales } = upload;
  if (completeLocales.length === 0) return [];
  const { results } = await project.queryFiles(
    completeLocales.map((locale) => ({
      fileId: source.fileId,
      versionId: source.versionId,
      branchId: upload.branchData.currentBranch.id,
      locale,
    }))
  );
  const missing = completeLocales.filter(
    (_locale, index) => results[index]?.status === 'not_found'
  );
  if (missing.length === 0) return [];
  const branchId = upload.branchData.currentBranch.id;
  const uploaded = await upload.project.uploadTranslations([
    {
      source: { ...source, branchId },
      translations: missing.map((locale) => ({
        fileName: source.fileName,
        fileFormat: source.fileFormat,
        fileId: source.fileId,
        versionId: source.versionId,
        branchId,
        locale,
        content: upload.contents[locale],
      })),
    },
  ]);
  const failed = failedLocales(missing, uploaded.results);
  if (failed.length > 0) {
    reportFailures(source.fileName, failures(uploaded.results));
  }
  return missing.filter((locale) => !failed.includes(locale));
}
