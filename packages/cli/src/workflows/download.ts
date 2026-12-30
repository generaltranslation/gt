import path from 'node:path';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { Settings } from '../types/index.js';
import { requireProject } from '../utils/api.js';
import type { FileTranslationJob } from './steps/EnqueueStep.js';
import { clearLocaleDirs } from '../fs/clearLocaleDirs.js';
import {
  FileStatusTracker,
  PollTranslationJobsStep,
} from './steps/PollJobsStep.js';
import { DownloadTranslationsStep } from './steps/DownloadStep.js';
import { BranchData } from '../types/branch.js';
import {
  branchResolutionError,
  translationWaitTimeoutWarning,
} from '../console/index.js';
import { logErrorAndExit } from '../console/logging.js';
import { logger } from '../console/logger.js';
import { recordWarning } from '../state/translateWarnings.js';
import { BranchStep } from './steps/BranchStep.js';
import { FileProperties } from '../types/files.js';
import chalk from 'chalk';
import {
  getInlineElementsLabel,
  type InlineLibrary,
} from '../types/libraries.js';
import { TEMPLATE_FILE_NAME } from '../utils/constants.js';

export type FileTranslationData = {
  [fileId: string]: {
    versionId: string;
    fileName: string;
    /** Source component count for GTJSON files */
    componentCount?: number;
  };
};

/**
 * Checks the status of translations and downloads them using a workflow pattern
 * @param fileVersionData - Mapping of file IDs to their version and name information
 * @param jobData - Optional job data from enqueue operation
 * @param locales - The locales to wait for
 * @param timeoutDuration - The timeout duration for the wait in seconds
 * @param resolveOutputPath - Function to resolve the output path for a given source path and locale
 * @param options - Settings configuration
 * @param forceRetranslation - Whether to force retranslation
 * @param forceDownload - Whether to force download even if file exists
 * @returns True if all translations are downloaded successfully, false otherwise
 */
export async function runDownloadWorkflow({
  fileVersionData,
  jobData,
  branchData,
  locales,
  timeoutDuration,
  resolveOutputPath,
  options,
  inlineLibrary,
  forceRetranslation,
  forceDownload,
}: {
  fileVersionData: FileTranslationData;
  jobData: FileTranslationJob[] | undefined;
  branchData: BranchData | undefined;
  locales: string[];
  timeoutDuration: number;
  resolveOutputPath: (sourcePath: string, locale: string) => string | null;
  options: Settings;
  inlineLibrary?: InlineLibrary;
  forceRetranslation?: boolean;
  forceDownload?: boolean;
}): Promise<boolean> {
  const project = requireProject(options);
  if (!branchData) {
    // Run the branch step
    const branchStep = new BranchStep(project, options);
    const branchResult = await branchStep.run();
    if (!branchResult) {
      return logErrorAndExit(branchResolutionError);
    }
    branchData = branchResult;
  }
  // readLockfile uses _branchId to select branch-specific lockfile entries.
  // Keep it on a scoped copy so the caller's settings object is not mutated.
  const settingsForBranch: Settings = {
    ...options,
    _branchId: branchData.currentBranch.id,
  };
  // Prepare the query data
  const fileQueryData = prepareFileQueryData(
    fileVersionData,
    locales,
    branchData
  );

  // Initialize download status
  const fileTracker: FileStatusTracker = {
    completed: new Map<string, FileProperties>(),
    inProgress: new Map<string, FileProperties>(),
    failed: new Map<string, FileProperties>(),
    skipped: new Map<string, FileProperties>(),
  };

  // Step 1: Poll translation jobs if jobData exists
  let missingTranslations = false;
  if (jobData) {
    const pollStep = new PollTranslationJobsStep(project, inlineLibrary);
    const pollResult = await pollStep.run({
      fileTracker,
      fileQueryData,
      jobData,
      timeoutDuration,
      forceRetranslation,
    });

    if (!pollResult.success) {
      logger.warn(
        translationWaitTimeoutWarning(
          pollResult.fileTracker.inProgress.size,
          timeoutDuration,
          forceRetranslation
        )
      );
    }

    if (pollResult.fileTracker.failed.size > 0) {
      const failures: string[] = [];
      for (const [, value] of pollResult.fileTracker.failed) {
        const fileName =
          value.fileName === TEMPLATE_FILE_NAME
            ? `<${getInlineElementsLabel(inlineLibrary)}>`
            : value.fileName;
        const reason = createDiagnosticMessage({
          whatHappened: `Failed to translate for locale ${value.locale}`,
          details: value.failureReason,
        });
        failures.push(`- ${fileName}: ${reason}`);
        recordWarning('failed_translation', fileName, reason);
      }
      const failureMessage = createDiagnosticMessage({
        source: 'gt',
        severity: 'Error',
        whatHappened: `${pollResult.fileTracker.failed.size} file(s) failed to translate`,
        details: `\n${failures.join('\n')}`,
      });
      logger.error(failureMessage);
      missingTranslations = true;

      // If all files failed translation, exit early
      if (pollResult.fileTracker.completed.size === 0) {
        return false;
      }
    }

    // Even if polling timed out, still download whatever completed successfully
    if (!pollResult.success) {
      missingTranslations = true;
      if (pollResult.fileTracker.completed.size > 0) {
        logger.warn(
          chalk.yellow(
            `Timed out, but ${pollResult.fileTracker.completed.size} translation(s) completed successfully. Downloading completed files...`
          )
        );
      } else {
        return false;
      }
    }
  } else {
    for (const file of fileQueryData) {
      // Staging - assume all files are completed
      fileTracker.completed.set(
        `${file.branchId}:${file.fileId}:${file.versionId}:${file.locale}`,
        file
      );
    }
  }

  await clearCompletedLocaleDirs({
    fileTracker,
    locales,
    resolveOutputPath,
    options,
  });

  // Step 2: Download translations
  const downloadStep = new DownloadTranslationsStep(
    project,
    settingsForBranch,
    inlineLibrary
  );
  const downloadResult = await downloadStep.run({
    fileTracker,
    resolveOutputPath,
    forceDownload,
  });

  return downloadResult && !missingTranslations;
}

async function clearCompletedLocaleDirs({
  fileTracker,
  locales,
  resolveOutputPath,
  options,
}: {
  fileTracker: FileStatusTracker;
  locales: string[];
  resolveOutputPath: (sourcePath: string, locale: string) => string | null;
  options: Settings;
}): Promise<void> {
  if (
    options.options?.experimentalClearLocaleDirs !== true ||
    fileTracker.completed.size === 0
  ) {
    return;
  }

  const translatedFiles = new Set(
    Array.from(fileTracker.completed.values())
      .map((file) => {
        const outputPath = resolveOutputPath(file.fileName, file.locale);
        // Only clear if the output path is different from the source.
        return outputPath !== null && outputPath !== file.fileName
          ? outputPath
          : null;
      })
      .filter((filePath): filePath is string => filePath !== null)
  );

  if (translatedFiles.size === 0) return;

  const cwd = path.dirname(options.config);

  await clearLocaleDirs(
    translatedFiles,
    locales,
    options.options?.clearLocaleDirsExclude,
    cwd
  );
}

/**
 * Prepares the file query data from input data and locales
 */
function prepareFileQueryData(
  fileVersionData: FileTranslationData,
  locales: string[],
  branchData: BranchData
): FileProperties[] {
  const fileQueryData: FileProperties[] = [];

  for (const [fileId, fileVersion] of Object.entries(fileVersionData)) {
    for (const locale of locales) {
      fileQueryData.push({
        versionId: fileVersion.versionId,
        fileName: fileVersion.fileName,
        fileId,
        locale,
        branchId: branchData.currentBranch.id,
        componentCount: fileVersion.componentCount,
      });
    }
  }

  return fileQueryData;
}
