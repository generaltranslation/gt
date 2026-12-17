import { posix } from 'node:path';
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
import type { FileReference, OrphanedFile } from 'generaltranslation/types';

type MoveMapping = {
  oldFileId: string;
  newFileId: string;
  newFileName: string;
};

type UploadSourcesClient = Pick<
  ApiClient,
  | 'queryFileData'
  | 'getOrphanedFiles'
  | 'processFileMoves'
  | 'uploadSourceFiles'
>;
type UploadSourcesSettings = Pick<Settings, 'defaultLocale'>;

function uniqueByName<T extends { fileName: string }>(files: T[]) {
  const byName = new Map<string, T | null>();
  for (const file of files) {
    const { dir, name, ext } = posix.parse(file.fileName);
    const parts = name
      .toLowerCase()
      .split('.')
      .map((part) =>
        part.split(/[-_]+/).filter((word, i, words) => word !== words[i - 1])
      );
    const key = JSON.stringify([dir, parts, ext]);
    byName.set(key, byName.has(key) ? null : file);
  }
  return byName;
}

// An edited rename is only a reuse hint. Moving its head would overwrite any history already uploaded at the new path.
function detectEditedRenames(
  files: FileToUpload[],
  orphans: OrphanedFile[],
  moves: MoveMapping[],
  branchId: string
) {
  const hints = new Map<string, NonNullable<FileReference['renamedFrom']>>();
  if (orphans.length === 0) return hints;
  const claimed = new Set(
    moves.flatMap((move) => [move.oldFileId, move.newFileId])
  );
  const previous = uniqueByName(orphans);
  for (const [key, file] of uniqueByName(
    files.filter((file) => (file.branchId ?? branchId) === branchId)
  )) {
    const old = previous.get(key);
    if (
      !file ||
      !old ||
      file.fileFormat !== 'JSON' ||
      file.fileId === old.fileId ||
      file.versionId === old.versionId ||
      claimed.has(file.fileId) ||
      claimed.has(old.fileId)
    ) {
      continue;
    }
    hints.set(file.fileId, { fileId: old.fileId, versionId: old.versionId });
  }
  return hints;
}

export class UploadSourcesStep {
  private spinner = logger.createSpinner('dots');

  constructor(
    private gt: UploadSourcesClient,
    private settings: UploadSourcesSettings
  ) {}

  /**
   * Detects file moves by comparing local files against orphaned files.
   * A move is detected when a local file has the same versionId (content hash)
   * as an orphaned file but a different fileId (path hash).
   */
  private detectMoves(
    localFiles: FileToUpload[],
    orphanedFiles: OrphanedFile[]
  ): MoveMapping[] {
    const moves: MoveMapping[] = [];

    // Build a map of versionId -> orphaned file
    const orphansByVersionId = new Map<string, OrphanedFile>();
    for (const orphan of orphanedFiles) {
      orphansByVersionId.set(orphan.versionId, orphan);
    }

    // Check each local file against orphaned files
    for (const local of localFiles) {
      const orphan = orphansByVersionId.get(local.versionId);
      if (orphan && orphan.fileId !== local.fileId) {
        // Same content, different path = move detected
        moves.push({
          oldFileId: orphan.fileId,
          newFileId: local.fileId,
          newFileName: local.fileName,
        });
        // Remove from map to avoid matching same orphan twice
        orphansByVersionId.delete(local.versionId);
      }
    }

    return moves;
  }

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
    const [fileData, orphanedFilesResult] = await Promise.all([
      this.gt.queryFileData({
        sourceFiles: files.map((f) => ({
          fileId: f.fileId,
          versionId: f.versionId,
          branchId: f.branchId ?? currentBranchId,
        })),
      }),
      this.gt.getOrphanedFiles(
        currentBranchId,
        files.map((f) => f.fileId)
      ),
    ]);

    // Renamed and removed files, for localizing Mintlify redirects later
    recordOrphanedFileNames(
      orphanedFilesResult.orphanedFiles.map((orphan) => orphan.fileName)
    );

    // Detect file moves
    const moves = this.detectMoves(files, orphanedFilesResult.orphanedFiles);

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
      if (fileDataMap.has(key) || successfullyMovedFileIds.has(f.fileId)) {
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

    const renames = detectEditedRenames(
      files,
      orphanedFilesResult.orphanedFiles,
      moves,
      currentBranchId
    );
    for (const file of result) {
      const renamedFrom = renames.get(file.fileId);
      if (renamedFrom && file.branchId === currentBranchId)
        file.renamedFrom = renamedFrom;
    }

    const moveMsg = moves.length > 0 ? ` (${moves.length} moved)` : '';
    this.spinner.stop(chalk.green(`Files uploaded successfully${moveMsg}`));

    return result;
  }
}
