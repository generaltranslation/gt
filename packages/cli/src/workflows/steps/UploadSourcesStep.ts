import { attachRenames, planFileMoves } from '../utils/fileRenames.js';
import type { GetFileInfoResponse } from 'generaltranslation/api';
import type { FileToUpload } from 'generaltranslation/types';
import { logger } from '../../console/logger.js';
import { recordWarning } from '../../state/translateWarnings.js';
import {
  clearOrphanedFileNames,
  recordOrphanedFileNames,
} from '../../state/orphanedFileNames.js';
import type { ApiClient } from '../../utils/api.js';
import type { Settings } from '../../types/index.js';
import chalk from 'chalk';
import { BranchData } from '../../types/branch.js';
import type { FileReference } from 'generaltranslation/types';

type UploadSourcesClient = Pick<
  ApiClient,
  | 'queryFileData'
  | 'getOrphanedFiles'
  | 'processFileMoves'
  | 'uploadSourceFiles'
>;
type UploadSourcesSettings = Pick<Settings, 'defaultLocale'>;

export class UploadSourcesStep {
  private spinner = logger.createSpinner('dots');

  constructor(
    private gt: UploadSourcesClient,
    private settings: UploadSourcesSettings
  ) {}

  async run({
    files,
    branchData,
  }: {
    files: FileToUpload[];
    branchData: BranchData;
  }): Promise<FileReference[]> {
    clearOrphanedFileNames();
    if (files.length === 0) {
      logger.info('No files to upload found... skipping upload step');
      return [];
    }

    const currentBranchId = branchData.currentBranch.id;

    this.spinner.start(
      `Syncing ${files.length} file${files.length !== 1 ? 's' : ''} with General Translation API...`
    );

    // Query file data and orphaned files in parallel
    const [fileData, heads] = await Promise.all([
      this.gt.queryFileData({
        sourceFiles: files.map((f) => ({
          fileId: f.fileId,
          versionId: f.versionId,
          branchId: f.branchId ?? currentBranchId,
        })),
      }),
      this.gt.getOrphanedFiles(currentBranchId, []),
    ]);

    const { moves, orphans } = planFileMoves(
      files,
      heads.orphanedFiles,
      currentBranchId
    );
    recordOrphanedFileNames(orphans.map((file) => file.fileName));

    // Track successfully moved files
    let successfullyMovedFileIds = new Set<string>();

    // Process moves if any were detected
    if (moves.length > 0) {
      this.spinner.message(
        `Detected ${moves.length} moved file${moves.length !== 1 ? 's' : ''}, preserving translations...`
      );

      const moveResult = await this.gt.processFileMoves(moves, {
        branchId: currentBranchId,
      });

      // Only track files where the move actually succeeded
      successfullyMovedFileIds = new Set(
        moveResult.results.filter((r) => r.success).map((r) => r.newFileId)
      );

      const failed = moveResult.summary.failed;

      if (failed > 0) {
        logger.warn(
          `Failed to migrate ${failed} moved file${failed !== 1 ? 's' : ''}`
        );
        for (const r of moveResult.results) {
          if (!r.success) {
            const move = moves.find((m) => m.newFileId === r.newFileId);
            recordWarning(
              'failed_move',
              move?.newFileName ?? r.newFileId,
              r.error ?? 'Unknown error'
            );
          }
        }
      }
    }

    // Build a map of branch:fileId:versionId to fileData
    const fileDataMap = new Map<
      string,
      GetFileInfoResponse['sourceFiles'][number]
    >();
    fileData.sourceFiles?.forEach((f) => {
      fileDataMap.set(`${f.branchId}:${f.fileId}:${f.versionId}`, f);
    });

    // Build a list of files that need to be uploaded
    const filesToUpload: FileToUpload[] = [];
    const filesToSkipUpload: FileToUpload[] = [];
    files.forEach((f) => {
      const key = `${f.branchId ?? currentBranchId}:${f.fileId}:${f.versionId}`;
      if (
        fileDataMap.has(key) ||
        ((f.branchId ?? currentBranchId) === currentBranchId &&
          successfullyMovedFileIds.has(f.fileId))
      ) {
        filesToSkipUpload.push(f);
      } else {
        filesToUpload.push(f);
      }
    });

    const response = await this.gt.uploadSourceFiles(
      filesToUpload.map((f) => ({
        source: {
          ...f,
          branchId: f.branchId ?? currentBranchId,
          locale: this.settings.defaultLocale,
          incomingBranchId: branchData.incomingBranch?.id,
          checkedOutBranchId: branchData.checkedOutBranch?.id,
        },
      })),
      { sourceLocale: this.settings.defaultLocale }
    );

    // The API may not echo transformFormat, so preserve it from local inputs.
    const localFileMap = new Map(
      files.map((f) => [`${f.fileId}:${f.versionId}`, f])
    );

    const result: FileReference[] = response.uploadedFiles.map(
      (uploadedFile) => {
        const localFile = localFileMap.get(
          `${uploadedFile.fileId}:${uploadedFile.versionId}`
        );
        return {
          branchId:
            uploadedFile.branchId ?? localFile?.branchId ?? currentBranchId,
          fileId: uploadedFile.fileId,
          versionId: uploadedFile.versionId,
          fileName: uploadedFile.fileName,
          fileFormat: uploadedFile.fileFormat,
          dataFormat: localFile?.dataFormat,
          transformFormat: localFile?.transformFormat,
        };
      }
    );

    // Merge files that were already uploaded into the result
    result.push(
      ...filesToSkipUpload.map((f) => ({
        fileId: f.fileId,
        versionId: f.versionId,
        branchId: f.branchId ?? currentBranchId,
        fileName: f.fileName,
        fileFormat: f.fileFormat,
        transformFormat: f.transformFormat,
        dataFormat: f.dataFormat,
        locale: f.locale,
      }))
    );

    await attachRenames(
      result,
      orphans,
      currentBranchId,
      moves.filter((move) => successfullyMovedFileIds.has(move.newFileId))
    );

    const moveMsg = moves.length > 0 ? ` (${moves.length} moved)` : '';
    this.spinner.stop(chalk.green(`Files uploaded successfully${moveMsg}`));

    return result;
  }
}
