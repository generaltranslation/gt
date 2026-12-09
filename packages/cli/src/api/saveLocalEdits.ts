import { Settings } from '../types/index.js';
import { aggregateFiles } from '../formats/files/aggregateFiles.js';
import { collectAndSendUserEditDiffs } from './collectUserEditDiffs.js';
import { requireProject } from '../utils/api.js';
import { BranchStep } from '../workflows/steps/BranchStep.js';
import { logErrorAndExit } from '../console/logging.js';
import { logger } from '../console/logger.js';
import { branchResolutionError } from '../console/index.js';
import type { FileReference } from 'generaltranslation';
import chalk from 'chalk';
import { runPublishWorkflow } from '../workflows/publish.js';
import { readLockfile } from '../fs/config/downloadedVersions.js';
import { TEMPLATE_FILE_ID, TEMPLATE_FILE_NAME } from '../utils/constants.js';
import { shouldPublishGt } from '../utils/resolvePublish.js';
import { getWarnings } from '../state/translateWarnings.js';

/**
 * Uploads current source files to obtain file references, then collects and sends
 * diffs for all locales based on last downloaded versions. Does not enqueue translations.
 */
export async function saveLocalEdits(
  settings: Settings
): Promise<SaveLocalEditsOutcome> {
  const nothingToSave = { saved: false, skipped: 0, succeeded: true };
  if (!settings.files) return nothingToSave;

  // Collect current files from config
  const { files, publishMap } = await aggregateFiles(settings);
  // Nothing to save and no template to include: resolve the branch only once
  // there is something to read from the lockfile, since resolving it can
  // create the branch on the remote.
  if (!files.length && !lockfileHasTemplate(settings)) {
    return nothingToSave;
  }

  // Resolve the branch before reading anything out of the lockfile: a v1
  // lockfile keeps every branch it has seen, and without a branch it is read
  // from whichever one is listed first.
  const branchStep = new BranchStep(requireProject(settings), settings);
  const branchResult = await branchStep.run();
  if (!branchResult) {
    return logErrorAndExit(branchResolutionError);
  }
  const branchId = branchResult.currentBranch.id;
  const branchSettings: Settings = { ...settings, _branchId: branchId };

  const fileRefs = files.map((file) => ({
    fileName: file.fileName,
    fileFormat: file.fileFormat,
    fileId: file.fileId,
    versionId: file.versionId,
  }));

  // Include the GT JSON at its last downloaded version
  const gtJsonEntry = settings.files.placeholderPaths.gt
    ? readLockfile(branchSettings).entryMap.get(TEMPLATE_FILE_ID)
    : undefined;
  if (gtJsonEntry) {
    fileRefs.push({
      fileName: TEMPLATE_FILE_NAME,
      fileFormat: 'GTJSON',
      fileId: TEMPLATE_FILE_ID,
      versionId: gtJsonEntry.versionId,
    });
    const gtPublishValue = shouldPublishGt(settings);
    if (gtPublishValue !== undefined) {
      publishMap.set(TEMPLATE_FILE_ID, gtPublishValue);
    }
  }
  if (!fileRefs.length) return nothingToSave;

  const uploads = fileRefs.map((file) => ({
    ...file,
    branchId,
  })) satisfies FileReference[];

  const spinner = logger.createSpinner('dots');
  spinner.start('Saving local edits...');

  // Only the warnings this collection adds describe locales it could not save;
  // earlier runs leave their own warnings in the same list. An edit the API
  // failed to save is counted in `failed` instead.
  const warningsBefore = getWarnings().length;
  const { saved, failed } = await collectAndSendUserEditDiffs(
    uploads,
    settings
  );
  const skipped = getWarnings()
    .slice(warningsBefore)
    .filter((warning) => warning.category === 'skipped_file').length;
  const outcome = { saved: saved.length > 0, skipped };
  if (failed.length === 0) {
    spinner.stop(
      (skipped > 0 ? chalk.yellow : chalk.green)(saveLocalEditsMessage(outcome))
    );
  } else if (saved.length === 0) {
    spinner.stop(chalk.red('Local edits could not be saved'));
  } else {
    spinner.stop(
      chalk.yellow(
        `Saved ${saved.length} of ${saved.length + failed.length} local edits`
      )
    );
  }

  if (saved.length === 0) {
    return { ...outcome, succeeded: failed.length === 0 };
  }

  // Publish every configured file and every version an edit was saved to,
  // except versions with a failed edit, if publish config exists
  const versionKey = (file: { fileId: string; versionId: string }) =>
    `${file.fileId}:${file.versionId}`;
  const failedVersions = new Set(failed.map(versionKey));
  const versions = new Map(
    [...saved, ...fileRefs].map((file) => [versionKey(file), file])
  );
  const succeeded = await runPublishWorkflow(
    [...versions.values()].filter(
      (file) => !failedVersions.has(versionKey(file))
    ),
    publishMap,
    branchId,
    settings
  );
  return { ...outcome, succeeded };
}

/** Whether the lockfile holds the template, on any branch: a v1 lockfile keeps every branch it has seen. */
function lockfileHasTemplate(settings: Settings): boolean {
  if (!settings.files?.placeholderPaths.gt) return false;
  const { entryMap, originalV1 } = readLockfile(settings);
  return originalV1
    ? Object.values(originalV1.entries).some(
        (branch) => TEMPLATE_FILE_ID in branch
      )
    : entryMap.has(TEMPLATE_FILE_ID);
}

export type SaveLocalEditsOutcome = {
  /** At least one edit was saved. */
  saved: boolean;
  /** Locales the collector skipped, each already warned about. */
  skipped: number;
  /** False when every edit failed or the publish request failed. */
  succeeded: boolean;
};

/** The one completion message the command footer also uses. */
export const saveLocalEditsMessage = (
  outcome: Pick<SaveLocalEditsOutcome, 'saved' | 'skipped'>
): string => {
  // The count covers locales the collector skipped, which can include an
  // untouched file whose baseline only failed to parse. Name the count
  // instead of claiming the edits themselves were unsaved.
  const skipped = outcome.skipped > 0 ? ` (skipped: ${outcome.skipped})` : '';
  return outcome.saved
    ? `Local edits saved successfully${skipped}`
    : `No local edits were saved${skipped}`;
};
