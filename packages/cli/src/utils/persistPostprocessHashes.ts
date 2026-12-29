import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  findOrCreateEntry,
  readLockfile,
  writeLockfile,
} from '../fs/config/downloadedVersions.js';
import { hashStringSync } from './hash.js';
import { fileEncodingSkipReason } from '../console/index.js';
import { logger } from '../console/logger.js';
import { getRelative } from '../fs/findFilepath.js';
import { recordWarning } from '../state/translateWarnings.js';
import { readFileContent } from '../fs/fileContent.js';
import {
  emptyLocaleContent,
  localeContent,
} from '../formats/files/localeContent.js';
import type { DownloadMeta } from '../state/recentDownloads.js';
import type { Settings } from '../types/index.js';

export type RelocalizedStaticAsset = {
  filePath: string;
  sourcePath: string;
  locale: string;
  previousContent: string;
  content: string;
};

/**
 * Persist postprocessed content hashes for recently downloaded files into gt-lock.json.
 */
export function persistPostProcessHashes(
  settings: Settings,
  includeFiles: Set<string> | undefined,
  downloadedMeta: Map<string, DownloadMeta[]>
): void {
  if (!includeFiles || includeFiles.size === 0 || downloadedMeta.size === 0) {
    return;
  }

  const branchId = findDownloadedBranchId(includeFiles, downloadedMeta);
  if (!branchId) return;

  const { data, entryMap, originalV1 } = readLockfile({
    ...settings,
    _branchId: branchId,
  });
  let lockUpdated = false;

  for (const filePath of includeFiles) {
    const metas = downloadedMeta.get(filePath);
    const firstMeta = metas?.[0];
    if (!metas || !firstMeta) continue;
    if (!fs.existsSync(filePath)) continue;

    // Each hash stands for the locale's share of the file's pipeline content,
    // which is what upload records and user-edit detection compares against.
    const hashes: [DownloadMeta, string][] = [];
    try {
      const content = readFileContent(filePath, firstMeta.fileFormat);
      for (const meta of metas) {
        hashes.push([
          meta,
          hashStringSync(
            localeContent(content, meta.fileFormat, meta.locale) ??
              emptyLocaleContent(content, meta.fileFormat)
          ),
        ]);
      }
    } catch (error) {
      // The translation is already written; failing here would lose the whole
      // run's lockfile update over one unreadable file. Skip it and report it
      const relativePath = getRelative(filePath);
      const reason = fileEncodingSkipReason(error);
      logger.warn(`Skipping ${relativePath}: ${reason}`);
      recordWarning('skipped_file', relativePath, reason);
      continue;
    }

    for (const [meta, hash] of hashes) {
      const entry = findOrCreateEntry(
        entryMap,
        data.entries,
        meta.fileId,
        meta.versionId
      );

      const existing = entry.translations[meta.locale] || {};

      if (existing.postProcessHash !== hash) {
        entry.translations[meta.locale] = {
          ...existing,
          postProcessHash: hash,
        };
        lockUpdated = true;
      }
    }
  }

  if (lockUpdated) {
    writeLockfile(data, originalV1);
  }
}

function findDownloadedBranchId(
  includeFiles: Set<string>,
  downloadedMeta: Map<string, DownloadMeta[]>
): string | undefined {
  for (const filePath of includeFiles) {
    const branchId = downloadedMeta.get(filePath)?.[0]?.branchId;
    if (branchId) return branchId;
  }
  return undefined;
}

export function persistRelocalizedStaticAssetHashes(
  settings: Settings,
  changes: RelocalizedStaticAsset[]
): void {
  if (changes.length === 0) return;

  const { data, originalV1 } = readLockfile(settings);
  let lockUpdated = false;

  for (const change of changes) {
    for (const entry of data.entries) {
      const translation = entry.translations[change.locale];
      if (!translation?.postProcessHash) continue;

      const outputMatches =
        translation.fileName !== undefined &&
        path.resolve(translation.fileName) === path.resolve(change.filePath);
      const sourceMatches =
        entry.fileName !== undefined &&
        path.resolve(entry.fileName) === path.resolve(change.sourcePath);
      if (!outputMatches && !sourceMatches) continue;
      if (
        translation.postProcessHash !== hashStringSync(change.previousContent)
      ) {
        continue;
      }

      const contentHash = hashStringSync(change.content);
      if (translation.postProcessHash !== contentHash) {
        entry.translations[change.locale] = {
          ...translation,
          postProcessHash: contentHash,
        };
        lockUpdated = true;
      }
      break;
    }
  }

  if (lockUpdated) writeLockfile(data, originalV1);
}
