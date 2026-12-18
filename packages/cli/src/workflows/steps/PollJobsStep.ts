import chalk from 'chalk';
import type { JobResult, UnpolledJobResult } from '@generaltranslation/api';
import { logger } from '../../console/logger.js';
import type { ProjectHandle } from 'generaltranslation';
import type { FileTranslationJob } from './EnqueueStep.js';
import { TEMPLATE_FILE_NAME } from '../../utils/constants.js';
import type { FileProperties } from '../../types/files.js';
import {
  getFileTranslationKey,
  queryCompletedTranslationKeys,
} from '../utils/queryCompletedTranslations.js';
import {
  getInlineElementsLabel,
  type InlineLibrary,
} from '../../types/libraries.js';

export type PollJobsInput = {
  fileTracker: FileStatusTracker;
  fileQueryData: FileProperties[];
  jobData: FileTranslationJob[];
  timeoutDuration: number;
  forceRetranslation?: boolean;
};

export type FileStatusTracker = {
  completed: Map<string, FileProperties>;
  inProgress: Map<string, FileProperties>;
  failed: Map<string, FileProperties & { failureReason?: string }>;
  skipped: Map<string, FileProperties>;
};

export type PollJobsOutput = {
  success: boolean;
  fileTracker: FileStatusTracker;
};

export class PollTranslationJobsStep {
  private spinner: ReturnType<typeof logger.createProgressBar> | null = null;
  private previousProgress = 0;

  constructor(
    private api: ProjectHandle,
    private inlineLibrary?: InlineLibrary
  ) {}

  async run({
    fileTracker,
    fileQueryData,
    jobData,
    timeoutDuration,
    forceRetranslation,
  }: PollJobsInput): Promise<PollJobsOutput> {
    const startTime = Date.now();
    this.spinner = logger.createProgressBar(fileQueryData.length);
    const spinnerMessage = forceRetranslation
      ? 'Waiting for retranslation...'
      : 'Waiting for translation...';
    this.spinner.start(spinnerMessage);

    // Build a map of branchId:fileId:versionId:locale -> FileProperties
    const filePropertiesMap = new Map<string, FileProperties>();
    fileQueryData.forEach((item) => {
      filePropertiesMap.set(getFileTranslationKey(item), item);
    });

    // Initial query to check which files already have translations
    // Skip when force retranslation is enabled, since the server
    // no longer marks force-retranslated files as incomplete
    if (!forceRetranslation) {
      const completedKeys = await queryCompletedTranslationKeys(
        this.api,
        fileQueryData
      );

      completedKeys.forEach((fileKey) => {
        const fileProperties = filePropertiesMap.get(fileKey);
        if (fileProperties) {
          fileTracker.completed.set(fileKey, fileProperties);
        }
      });
    }

    // Job subjects already come back under the configured locale aliases.
    const jobKeys = new Set(
      jobData.map(({ subject }) => getFileTranslationKey(subject))
    );
    // jobId -> file data for the job
    const jobFileMap = new Map(jobData.map(({ id, subject }) => [id, subject]));

    // Categorize each file query item
    for (const item of fileQueryData) {
      const fileKey = getFileTranslationKey(item);

      // Check if translation already exists (completedAt is truthy)
      const existingTranslation = fileTracker.completed.get(fileKey);

      if (existingTranslation) {
        continue;
      }

      // Check if there's a job for this file
      if (jobKeys.has(fileKey)) {
        // Job exists - mark as in progress initially
        fileTracker.inProgress.set(fileKey, item);
      } else {
        // No job and no existing translation - mark as skipped
        fileTracker.skipped.set(fileKey, item);
      }
    }

    // Update spinner with initial status
    this.updateSpinner(fileTracker, fileQueryData);

    // If force retranslation, don't skip the initial check
    if (!forceRetranslation) {
      // Check if all jobs are already complete
      if (fileTracker.inProgress.size === 0) {
        this.spinner.stop(chalk.green('All translations ready'));
        return { success: true, fileTracker };
      }
    }

    const timeoutSeconds = Math.max(
      0,
      timeoutDuration - (Date.now() - startTime) / 1000
    );

    const updateJobStatuses = (
      statuses: readonly (JobResult | UnpolledJobResult)[]
    ) => {
      for (const job of statuses) {
        const jobFileProperties = jobFileMap.get(job.id);
        if (!jobFileProperties) continue;

        const fileKey = `${jobFileProperties.branchId}:${jobFileProperties.fileId}:${jobFileProperties.versionId}:${jobFileProperties.locale}`;
        const fileProperties = filePropertiesMap.get(fileKey);
        if (!fileProperties) continue;

        if (job.status === 'completed') {
          fileTracker.completed.set(fileKey, fileProperties);
        } else if (job.status === 'failed') {
          fileTracker.failed.set(fileKey, {
            ...fileProperties,
            failureReason: job.error ?? undefined,
          });
        } else if (job.status === 'not_found') {
          fileTracker.failed.set(fileKey, {
            ...fileProperties,
            failureReason:
              'The server did not return this translation job. Run the command again.',
          });
        } else {
          continue;
        }
        fileTracker.inProgress.delete(fileKey);
        jobFileMap.delete(job.id);
      }
      this.updateSpinner(fileTracker, fileQueryData);
    };

    try {
      const result = await this.api.awaitJobs([...jobFileMap.keys()], {
        pollingIntervalSeconds: 5,
        timeoutSeconds,
        onPoll: updateJobStatuses,
      });
      if (result.complete) updateJobStatuses(result.jobs);
    } catch (error) {
      this.spinner.stop(chalk.red('Error checking translation job status'));
      throw error;
    }

    if (fileTracker.inProgress.size === 0) {
      this.spinner.stop(chalk.green('Translation jobs finished'));
      return { success: true, fileTracker };
    }

    this.spinner.stop(chalk.red('Timed out waiting for translation jobs'));
    return { success: false, fileTracker };
  }

  private updateSpinner(
    fileTracker: FileStatusTracker,
    fileQueryData: FileProperties[]
  ): void {
    if (!this.spinner) return;

    const statusText = this.generateStatusSuffixText(
      fileTracker,
      fileQueryData
    );
    const currentProgress =
      fileTracker.completed.size +
      fileTracker.failed.size +
      fileTracker.skipped.size;
    const progressDelta = currentProgress - this.previousProgress;
    this.spinner.advance(progressDelta, statusText);
    this.previousProgress = currentProgress;
  }

  private generateStatusSuffixText(
    fileTracker: FileStatusTracker,
    fileQueryData: FileProperties[]
  ): string {
    // Simple progress indicator
    const progressText = `${chalk.green(
      `[${
        fileTracker.completed.size +
        fileTracker.failed.size +
        fileTracker.skipped.size
      }/${fileQueryData.length}]`
    )} translations completed`;

    // Get terminal height to adapt our output
    const terminalHeight = process.stdout.rows || 24;

    // If terminal is very small, just show the basic progress
    if (terminalHeight < 6) {
      return progressText;
    }

    const newSuffixText = [progressText];

    // Organize data by filename : locale
    const fileStatus = new Map<
      string,
      {
        completed: Set<string>;
        pending: Set<string>;
        failed: Set<string>;
        skipped: Set<string>;
      }
    >();

    // Initialize with all files and locales from fileQueryData
    for (const item of fileQueryData) {
      if (!fileStatus.has(item.fileName)) {
        fileStatus.set(item.fileName, {
          completed: new Set(),
          pending: new Set([item.locale]),
          failed: new Set(),
          skipped: new Set(),
        });
      } else {
        fileStatus.get(item.fileName)?.pending.add(item.locale);
      }
    }

    // Mark which ones are completed, failed, or skipped
    for (const [_, fileProperties] of fileTracker.completed) {
      const { fileName, locale } = fileProperties;
      const status = fileStatus.get(fileName);
      if (status) {
        status.pending.delete(locale);
        status.completed.add(locale);
      }
    }

    for (const [_, fileProperties] of fileTracker.failed) {
      const { fileName, locale } = fileProperties;
      const status = fileStatus.get(fileName);
      if (status) {
        status.pending.delete(locale);
        status.failed.add(locale);
      }
    }

    for (const [_, fileProperties] of fileTracker.skipped) {
      const { fileName, locale } = fileProperties;
      const status = fileStatus.get(fileName);
      if (status) {
        status.pending.delete(locale);
        status.skipped.add(locale);
      }
    }

    // Calculate how many files we can show based on terminal height
    const filesArray = Array.from(fileStatus.entries());
    const maxFilesToShow = Math.min(
      filesArray.length,
      terminalHeight - 3 // Header + progress + buffer
    );

    // Display each file with its status on a single line
    for (const [fileName, status] of filesArray.slice(0, maxFilesToShow)) {
      // Create condensed locale status
      const localeStatuses: { locale: string; status: string }[] = [];

      // Add completed locales (green)
      if (status.completed.size > 0) {
        localeStatuses.push(
          ...Array.from(status.completed).map((locale) => ({
            locale,
            status: 'completed',
          }))
        );
      }

      // Add skipped locales (green)
      if (status.skipped.size > 0) {
        localeStatuses.push(
          ...Array.from(status.skipped).map((locale) => ({
            locale,
            status: 'skipped',
          }))
        );
      }

      // Add failed locales (red)
      if (status.failed.size > 0) {
        localeStatuses.push(
          ...Array.from(status.failed).map((locale) => ({
            locale,
            status: 'failed',
          }))
        );
      }

      // Add pending locales (yellow)
      if (status.pending.size > 0) {
        localeStatuses.push(
          ...Array.from(status.pending).map((locale) => ({
            locale,
            status: 'pending',
          }))
        );
      }

      // Sort localeStatuses by locale
      localeStatuses.sort((a, b) => a.locale.localeCompare(b.locale));

      // Add colors
      const localeString = localeStatuses
        .map((locale) => {
          if (locale.status === 'completed') {
            return chalk.green(locale.locale);
          } else if (locale.status === 'skipped') {
            return chalk.gray(locale.locale);
          } else if (locale.status === 'failed') {
            return chalk.red(locale.locale);
          } else if (locale.status === 'pending') {
            return chalk.yellow(locale.locale);
          }
        })
        .join(', ');

      // Format the line
      const prettyFileName =
        fileName === TEMPLATE_FILE_NAME
          ? `<${getInlineElementsLabel(this.inlineLibrary)}>`
          : fileName;
      newSuffixText.push(`${chalk.bold(prettyFileName)} [${localeString}]`);
    }

    // If we couldn't show all files, add an indicator
    if (filesArray.length > maxFilesToShow) {
      newSuffixText.push(
        `... and ${filesArray.length - maxFilesToShow} more files`
      );
    }

    return newSuffixText.join('\n');
  }
}
