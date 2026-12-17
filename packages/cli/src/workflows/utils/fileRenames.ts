import { win32 } from 'node:path';
import type {
  FileReference,
  FileToUpload,
  MoveMapping,
  OrphanedFile,
} from 'generaltranslation/types';
import { readPreviousPaths } from '../../git/renames.js';

function uniqueBy<T>(files: T[], keyOf: (file: T) => string) {
  const index = new Map<string, T | null>();
  for (const file of files) {
    const key = keyOf(file);
    index.set(key, index.has(key) ? null : file);
  }
  return index;
}

function nameKey(file: Pick<FileReference, 'fileName'>) {
  const { dir, name, ext } = win32.parse(file.fileName);
  const parts = name
    .toLowerCase()
    .split('.')
    .map((part) =>
      part.split(/[-_]+/).filter((word, i, words) => word !== words[i - 1])
    );
  return JSON.stringify([dir, parts, ext]);
}

export function planFileMoves(
  files: FileToUpload[],
  heads: OrphanedFile[],
  branchId: string
) {
  const local = files.filter(
    (file) => (file.branchId ?? branchId) === branchId
  );
  const ids = new Set(local.map((file) => file.fileId));
  const existing = new Set(heads.map((file) => file.fileId));
  const orphans = heads.filter((head) => !ids.has(head.fileId));
  const prior = uniqueBy(orphans, (file) => file.versionId);
  const moves: MoveMapping[] = [];
  for (const [version, file] of uniqueBy(local, (file) => file.versionId)) {
    const old = prior.get(version);
    if (!old || !file || existing.has(file.fileId)) continue;
    moves.push({
      oldFileId: old.fileId,
      newFileId: file.fileId,
      newFileName: file.fileName,
    });
  }
  return { moves, orphans };
}

function gitPath({ fileName }: OrphanedFile) {
  return fileName.split('\\').join('/');
}

function findPredecessor(
  file: FileReference,
  paths: Map<string, string | null>,
  byPath: Map<string, OrphanedFile | null>
) {
  const seen = new Set<string>();
  let path = paths.get(gitPath(file));
  while (path && !seen.has(path)) {
    if (byPath.has(path)) return byPath.get(path);
    seen.add(path);
    path = paths.get(path);
  }
  return undefined;
}

export async function attachRenames(
  files: FileReference[],
  orphans: OrphanedFile[],
  branchId: string,
  moves: MoveMapping[] = []
) {
  const claimed = new Set(
    moves.flatMap((move) => [move.oldFileId, move.newFileId])
  );
  const local = files.filter(
    (file) =>
      file.branchId === branchId &&
      file.fileFormat === 'JSON' &&
      !claimed.has(file.fileId)
  );
  const available = orphans.filter((file) => !claimed.has(file.fileId));
  if (!local.length || !available.length) return;
  const byVersion = uniqueBy(available, (file) => file.versionId);
  const localVersions = uniqueBy(local, (file) => file.versionId);
  const byName = uniqueBy(available, nameKey);
  const destinations = uniqueBy(local, nameKey);
  const byPath = uniqueBy(available, gitPath);
  const paths = await readPreviousPaths();
  const matches = local.flatMap((file) => {
    const key = nameKey(file);
    const old =
      findPredecessor(file, paths, byPath) ??
      (localVersions.get(file.versionId) === file
        ? byVersion.get(file.versionId)
        : undefined) ??
      (destinations.get(key) === file ? byName.get(key) : undefined);
    return old && old.fileId !== file.fileId ? [{ file, old }] : [];
  });
  for (const match of uniqueBy(matches, (match) => match.old.fileId).values()) {
    if (!match) continue;
    const { file, old } = match;
    file.renamedFrom = { fileId: old.fileId, versionId: old.versionId };
  }
}

export function coexistingRenames(files: FileReference[]) {
  const groups = new Map<string, FileReference[]>();
  for (const file of files) {
    if (file.fileFormat !== 'JSON') continue;
    const key = JSON.stringify([file.branchId, nameKey(file)]);
    const group = groups.get(key) ?? [];
    group.push(file);
    groups.set(key, group);
  }
  return [...groups.values()].filter(
    (group) => group.length === 2 && group[0].fileId !== group[1].fileId
  );
}
