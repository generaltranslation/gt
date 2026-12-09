import type { FileFormat } from '@generaltranslation/api';

export type DownloadMeta = {
  branchId: string;
  fileId: string;
  versionId: string;
  locale: string;
  // The format the file was written as, so it can be read back the same way.
  fileFormat: FileFormat;
  inputPath?: string;
};

const recent = new Set<string>();
let branchId: string | undefined;
// A file that holds every locale (a Mintlify composite docs.json) is written once per
// locale, so a path keeps one entry per locale rather than the last one.
const recentMeta = new Map<string, DownloadMeta[]>();
const remerged = new Set<string>();

/** A file streamed to disk records its branch alone: metadata would have its hash taken, which reads all of it into memory. */
export function recordDownloaded(
  filePath: string,
  meta: DownloadMeta | Pick<DownloadMeta, 'branchId'>
) {
  recent.add(filePath);
  branchId = meta.branchId;
  if (!('fileId' in meta)) return;
  const metas = recentMeta.get(filePath) ?? [];
  recentMeta.set(filePath, [
    ...metas.filter((existing) => existing.locale !== meta.locale),
    meta,
  ]);
}

/**
 * Track a file that was re-merged with the source
 * so that postprocessing still runs on it.
 */
export function recordRemerged(filePath: string) {
  remerged.add(filePath);
}

export function getDownloaded(): Set<string> {
  return recent;
}

/** Files that need postprocessing: downloaded OR re-merged */
export function getNeedsPostprocessing(): Set<string> {
  return new Set([...recent, ...remerged]);
}

export function getDownloadedMeta(): Map<string, DownloadMeta[]> {
  return recentMeta;
}

/** The branch this run downloaded from. */
export function getDownloadedBranchId(): string | undefined {
  return branchId;
}

export function clearDownloaded() {
  recent.clear();
  branchId = undefined;
  recentMeta.clear();
  remerged.clear();
}
