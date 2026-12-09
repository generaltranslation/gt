import type { FileToUpload, ProjectHandle } from 'generaltranslation';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import { logger } from '../console/logger.js';
import { sortJsonString } from '../fs/sortedJson.js';
import { recordWarning } from '../state/translateWarnings.js';
import type { BranchData } from '../types/branch.js';
import type { Settings } from '../types/index.js';
import { hashStringSync } from '../utils/hash.js';

export type MigrationUploadClient = Pick<
  ProjectHandle,
  'uploadSourceFiles' | 'uploadTranslations'
>;

export type MigrationUpload = {
  project: MigrationUploadClient;
  settings: Pick<Settings, 'defaultLocale'>;
  branchData: BranchData;
  source: FileToUpload;
  /** Each locale's migrated translations, serialized as they are written locally. */
  contents: Record<string, string>;
};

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
    .map((result) => formatDiagnosticErrorDetails(result.error) ?? '');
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
        // The locales are the keys of `contents`.
        content: contents[locale]!,
      })),
    },
  ]);
  return failures(results);
}

/**
 * Uploads the migrated translations under a seed version, then the current
 * GTJSON source, which takes the seed as its previous version. A translation
 * upload completes its locale, so the current version gets none: `gt
 * translate` reuses the seed's translations and translates only the rest.
 */
export async function uploadMigration(
  upload: MigrationUpload
): Promise<boolean> {
  const { source, contents } = upload;
  const seedVersionId = getSeedVersionId(source.versionId);
  let failed = await uploadSource(upload, {
    ...source,
    versionId: seedVersionId,
  });
  if (failed.length === 0) {
    failed = await uploadTranslations(
      upload,
      seedVersionId,
      Object.keys(contents)
    );
  }
  // Uploaded even when it exists, so the current version follows the seed and ends as the branch head.
  if (failed.length === 0) failed = await uploadSource(upload, source);
  if (failed.length > 0) {
    reportFailures(source.fileName, failed);
    return false;
  }
  return true;
}
