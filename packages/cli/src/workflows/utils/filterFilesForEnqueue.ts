import { coexistingRenames } from './fileRenames.js';
import type { ApiClient } from '../../utils/api.js';
import type { FileReference } from 'generaltranslation/types';
import type { FileProperties } from '../../types/files.js';
import {
  getFileTranslationKey,
  queryCompletedTranslationKeys,
} from './queryCompletedTranslations.js';

type FilterFilesForEnqueueClient = Pick<ApiClient, 'queryFileData'>;

export type EnqueueFilterResult = {
  filesToEnqueue: FileReference[];
  skippedFiles: FileReference[];
};

export async function filterFilesForEnqueue({
  gt,
  files,
  locales,
  force,
}: {
  gt: FilterFilesForEnqueueClient;
  files: FileReference[];
  locales: string[];
  force?: boolean;
}): Promise<EnqueueFilterResult> {
  if (force || files.length === 0 || locales.length === 0) {
    return { filesToEnqueue: files, skippedFiles: [] };
  }

  const fileQueryData: FileProperties[] = files.flatMap((file) =>
    locales.map((locale) => ({
      branchId: file.branchId,
      fileId: file.fileId,
      versionId: file.versionId,
      fileName: file.fileName,
      locale,
    }))
  );

  const siblings = coexistingRenames(files);
  let completedKeys: Set<string>;
  try {
    completedKeys = await queryCompletedTranslationKeys(gt, fileQueryData);
  } catch (error) {
    if (siblings.length) throw error;
    return { filesToEnqueue: files, skippedFiles: [] };
  }

  const filesToEnqueue: FileReference[] = [];
  const skippedFiles: FileReference[] = [];

  const completed = (file: FileReference, locale: string) =>
    completedKeys.has(getFileTranslationKey({ ...file, locale }));

  for (const file of files) {
    const hasEveryLocale = locales.every((locale) => completed(file, locale));
    if (hasEveryLocale) {
      skippedFiles.push(file);
    } else {
      filesToEnqueue.push(file);
    }
  }

  // A sibling is a predecessor only if it has a strict superset of completed locales.
  for (const [left, right] of siblings) {
    const onlyLeft = locales.some(
      (locale) => completed(left, locale) && !completed(right, locale)
    );
    const onlyRight = locales.some(
      (locale) => completed(right, locale) && !completed(left, locale)
    );
    if (onlyLeft === onlyRight) continue;
    const [old, file] = onlyLeft ? [left, right] : [right, left];
    file.renamedFrom ??= { fileId: old.fileId, versionId: old.versionId };
  }
  return { filesToEnqueue, skippedFiles };
}
