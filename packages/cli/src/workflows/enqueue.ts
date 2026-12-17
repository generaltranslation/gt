import { attachRenames, planFileMoves } from './utils/fileRenames.js';
import { logCollectedFiles, logErrorAndExit } from '../console/logging.js';
import { branchResolutionError, withOriginalError } from '../console/index.js';
import { Settings, TranslateFlags } from '../types/index.js';
import { api } from '../utils/api.js';
import { EnqueueFilesResult, FileToUpload } from 'generaltranslation/types';
import { EnqueueStep } from './steps/EnqueueStep.js';
import { BranchStep } from './steps/BranchStep.js';
import { logger } from '../console/logger.js';
import { filterFilesForEnqueue } from './utils/filterFilesForEnqueue.js';
import { syncFonts } from './utils/syncFonts.js';
import type { InlineLibrary } from '../types/libraries.js';

/**
 * Enqueues translations for a given set of files
 *  - Only enqueues uploaded files
 *  - Don't have to worry about double enqueuing files because dedupe on API side
 *
 * @param {FileTranslationData} fileVersionData - The file version data
 * @param {TranslateFlags} options - The options for the enqueue operation
 * @param {Settings} settings - The settings for the enqueue operation
 * @returns {Promise<EnqueueFilesResult>} The enqueue result
 */
export async function runEnqueueWorkflow({
  files,
  options,
  settings,
  inlineLibrary,
}: {
  files: FileToUpload[];
  options: TranslateFlags;
  settings: Settings;
  inlineLibrary?: InlineLibrary;
}): Promise<EnqueueFilesResult> {
  try {
    // Log files to be enqueued
    logCollectedFiles(files, undefined, inlineLibrary);

    logger.debug('Files: ' + JSON.stringify(files, null, 2));

    // Sync fonts before enqueueing so the translation jobs (e.g. Lottie
    // layout refinement) can use them instead of fallback fonts.
    await syncFonts(settings);

    // Create workflow with steps
    const branchStep = new BranchStep(api, settings);
    // const queryFileDataStep = new QueryFileDataStep(gt);
    const enqueueStep = new EnqueueStep(api, settings, options.force);

    // (1) run the branch step
    const branchData = await branchStep.run();
    if (!branchData) {
      return logErrorAndExit(branchResolutionError);
    }
    logger.debug('Branch data: ' + JSON.stringify(branchData, null, 2));

    // (2) Enqueue the files
    const branchId = branchData.currentBranch.id;
    const filesWithBranch = files.map((file) => ({
      ...file,
      branchId: file.branchId ?? branchId,
    }));
    if (
      !options.force &&
      filesWithBranch.some(
        (file) => file.fileFormat === 'JSON' && file.branchId === branchId
      )
    ) {
      const heads = await api.getOrphanedFiles(branchId, []);
      const { orphans } = planFileMoves(files, heads.orphanedFiles, branchId);
      await attachRenames(filesWithBranch, orphans, branchId);
    }
    const { filesToEnqueue, skippedFiles } = await filterFilesForEnqueue({
      gt: api,
      files: filesWithBranch,
      locales: settings.locales,
      force: options.force,
    });
    if (skippedFiles.length > 0) {
      logger.info(
        `Skipped enqueue for ${skippedFiles.length} already translated file${skippedFiles.length === 1 ? '' : 's'}`
      );
    }

    const enqueueResult = await enqueueStep.run(filesToEnqueue);

    logger.debug('Enqueue result: ' + JSON.stringify(enqueueResult, null, 2));

    logEnqueueResult(
      enqueueResult,
      filesToEnqueue.length === 0 ? files.length : filesToEnqueue.length
    );
    return enqueueResult;
  } catch (error) {
    return logErrorAndExit(
      withOriginalError(
        'Translations could not be enqueued. Check the files, branch configuration, and API credentials, then try again.',
        error
      )
    );
  }
}

// ----- Helper functions ----- //

/**
 * Logs the enqueue result
 * @param enqueueResult - The enqueue result
 * @returns void
 */
function logEnqueueResult(
  enqueueResult: EnqueueFilesResult,
  fileCount: number
): void {
  if (Object.keys(enqueueResult.jobData).length === 0) {
    logger.success(
      `All ${fileCount} ${fileCount === 1 ? 'file' : 'files'} already translated. 0 files enqueued.`
    );
  } else {
    logger.success(enqueueResult.message);
  }
}
