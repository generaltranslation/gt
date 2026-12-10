import fs from 'node:fs';
import path from 'node:path';
import { logger } from '../../console/logger.js';
import { formatDiagnosticErrorDetails } from 'generaltranslation/diagnostics';
import { stringifyJson } from '../stringifyJson.js';
import type { Settings } from '../../types/index.js';

const GT_LOCK_FILE = 'gt-lock.json';

/**
 * What @generaltranslation/paraglide-js keeps of each source file for its
 * next run: a cache, each entry valid only for the content hash it holds.
 */
export const USAGE_CONTEXT_KEY = 'paraglide-usage-context';

/** What the gt CLI keeps of each source file's extraction for its next run. */
export const EXTRACTION_CACHE_KEY = 'extractionCache';

/** Sections other tools and caches own, which every write of the lockfile keeps. */
const CARRIED_KEYS = [USAGE_CONTEXT_KEY, EXTRACTION_CACHE_KEY];

// ── V2 types (internal working format) ──────────────────────────────

export type DownloadedTranslation = {
  updatedAt?: string;
  postProcessHash?: string;
  fileName?: string; // output path for this locale, e.g. "es-US/my/file/path.mdx"
};

export type DownloadedVersionEntry = {
  fileId: string;
  versionId: string;
  fileName?: string; // source file path
  staged?: boolean; // true if this entry was staged but not yet downloaded
  translations: {
    [locale: string]: DownloadedTranslation;
  };
};

export type DownloadedVersions = {
  version: 2;
  branchId: string;
  entries: DownloadedVersionEntry[];
};

// ── V1 types (backwards compatibility) ──────────────────────────────

type DownloadedVersionEntryV1 = {
  fileName?: string;
  updatedAt?: string;
  postProcessHash?: string;
  sourceHash?: string;
};

export type DownloadedVersionsV1 = {
  version: number;
  entries: {
    [branchId: string]: {
      [fileId: string]: {
        [versionId: string]: { [locale: string]: DownloadedVersionEntryV1 };
      };
    };
  };
};

// ── Conversion helpers ──────────────────────────────────────────────

function convertV1ToV2(
  v1: DownloadedVersionsV1,
  branchId: string
): DownloadedVersions {
  const branchEntries = v1.entries?.[branchId];
  if (!branchEntries) {
    return { version: 2, branchId, entries: [] };
  }

  const entries: DownloadedVersionEntry[] = [];

  for (const [fileId, versions] of Object.entries(branchEntries)) {
    const versionEntries = Object.entries(versions);
    const [firstVersion] = versionEntries;
    if (!firstVersion) continue;

    // Pick the versionId with the most recent updatedAt, defaulting to the first
    let [latestVersionId, latestLocales] = firstVersion;
    let latestTime = 0;

    for (const [versionId, locales] of versionEntries) {
      for (const entry of Object.values(locales)) {
        const t = entry.updatedAt ? Date.parse(entry.updatedAt) : 0;
        if (t > latestTime) {
          latestTime = t;
          latestVersionId = versionId;
          latestLocales = locales;
        }
      }
    }

    const translations: { [locale: string]: DownloadedTranslation } = {};

    for (const [locale, entry] of Object.entries(latestLocales)) {
      translations[locale] = {
        ...(entry.updatedAt ? { updatedAt: entry.updatedAt } : {}),
        ...(entry.postProcessHash
          ? { postProcessHash: entry.postProcessHash }
          : {}),
      };
    }

    entries.push({
      fileId,
      versionId: latestVersionId,
      translations,
    });
  }

  return { version: 2, branchId, entries };
}

function convertV2ToV1Branch(
  v2: DownloadedVersions
): DownloadedVersionsV1['entries'][string] {
  const branch: DownloadedVersionsV1['entries'][string] = {};

  for (const entry of v2.entries) {
    const fileVersions = (branch[entry.fileId] ??= {});
    const versionLocales = (fileVersions[entry.versionId] ??= {});

    for (const [locale, translation] of Object.entries(entry.translations)) {
      versionLocales[locale] = {
        ...(translation.updatedAt ? { updatedAt: translation.updatedAt } : {}),
        ...(translation.postProcessHash
          ? { postProcessHash: translation.postProcessHash }
          : {}),
      };
    }
  }

  return branch;
}

// ── Public API ──────────────────────────────────────────────────────

/**
 * Reads the lockfile and returns v2 data regardless of the on-disk format.
 * If the file is v1, `originalV1` contains the full v1 data so that
 * `writeLockfile` can merge changes back without losing other branches.
 */
export function readLockfile(settings: Settings): {
  data: DownloadedVersions;
  entryMap: EntryMap;
  originalV1: DownloadedVersionsV1 | null;
} {
  let branchId = settings._branchId ?? '';

  let data: DownloadedVersions;
  let originalV1: DownloadedVersionsV1 | null = null;

  try {
    const rootPath = path.join(process.cwd(), GT_LOCK_FILE);
    if (!fs.existsSync(rootPath)) {
      data = { version: 2, branchId, entries: [] };
    } else {
      const raw = JSON.parse(fs.readFileSync(rootPath, 'utf8'));
      if (!raw || typeof raw !== 'object' || !raw.entries) {
        data = { version: 2, branchId, entries: [] };
      } else if (raw.version === 2 && Array.isArray(raw.entries)) {
        data = raw as DownloadedVersions;
        if (branchId) data.branchId = branchId;
      } else {
        originalV1 = raw as DownloadedVersionsV1;
        if (!branchId) {
          const [firstBranchId] = Object.keys(originalV1.entries);
          if (firstBranchId !== undefined) branchId = firstBranchId;
        }
        data = convertV1ToV2(originalV1, branchId);
      }

      for (const key of CARRIED_KEYS) {
        if (raw && typeof raw === 'object' && key in raw) {
          Object.assign(data, { [key]: raw[key] });
        }
      }
    }
  } catch (error) {
    logger.error(`An error occurred while reading ${GT_LOCK_FILE}: ${error}`);
    data = { version: 2, branchId, entries: [] };
  }

  return { data, entryMap: buildEntryMap(data.entries), originalV1 };
}

/**
 * Writes the lockfile. If `originalV1` is provided, merges the current
 * branch's data back into the v1 structure (preserving other branches)
 * and writes v1 format. Otherwise writes v2.
 */
export function writeLockfile(
  data: DownloadedVersions,
  originalV1: DownloadedVersionsV1 | null
): void {
  try {
    const filepath = path.join(process.cwd(), GT_LOCK_FILE);
    fs.mkdirSync(path.dirname(filepath), { recursive: true });
    const carried = readCarriedSections(filepath);

    // V1 format can't represent the staged flag — upgrade to V2 if any entries are staged
    if (originalV1 && !data.entries.some((e) => e.staged)) {
      const mergedV1: DownloadedVersionsV1 = {
        ...originalV1,
        entries: {
          ...originalV1.entries,
          [data.branchId]: convertV2ToV1Branch(data),
        },
      };
      writeAtomically(filepath, stringifyJson(withSections(mergedV1, carried)));
    } else {
      writeAtomically(filepath, stringifyJson(withSections(data, carried)));
    }
  } catch (error) {
    logger.error(`An error occurred while updating ${GT_LOCK_FILE}: ${error}`);
  }
}

/**
 * The sections other tools own, as the lockfile holds them now: another
 * writer may have changed them since this one read it. Undefined when the
 * file does not parse.
 */
function readCarriedSections(
  filepath: string
): Record<string, unknown> | undefined {
  let raw: unknown;
  try {
    raw = fs.existsSync(filepath)
      ? JSON.parse(fs.readFileSync(filepath, 'utf8'))
      : {};
  } catch {
    return undefined;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  return Object.fromEntries(
    Object.entries(raw).filter(([key]) => CARRIED_KEYS.includes(key))
  );
}

/** `lock` with the `carried` sections in place of its own, when they could be read. */
function withSections<T extends object>(
  lock: T,
  carried: Record<string, unknown> | undefined
): T {
  if (!carried) return lock;
  return {
    ...Object.fromEntries(
      Object.entries(lock).filter(([key]) => !CARRIED_KEYS.includes(key))
    ),
    ...carried,
  } as T;
}

/** Replaces a file at once, so a reader or another writer never sees it half written. */
function writeAtomically(filepath: string, text: string): void {
  const temporary = `${filepath}.${process.pid}-${Date.now()}.tmp`;
  try {
    fs.writeFileSync(temporary, text);
    fs.renameSync(temporary, filepath);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
}

/** The `key` section of the lockfile, or undefined when there is none. */
export function readLockSection(key: string): unknown {
  try {
    const raw = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), GT_LOCK_FILE), 'utf8')
    );
    return raw && typeof raw === 'object' ? raw[key] : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Sets the `key` section of the lockfile, leaving every other section as it
 * is. A lockfile that does not parse, as one with merge conflicts, is left
 * alone.
 */
export function writeLockSection(key: string, value: unknown): void {
  const filepath = path.join(process.cwd(), GT_LOCK_FILE);
  try {
    const original = fs.existsSync(filepath)
      ? fs.readFileSync(filepath, 'utf8')
      : undefined;
    let data: Record<string, unknown> = {
      version: 2,
      branchId: '',
      entries: [],
    };
    if (original !== undefined) {
      try {
        data = JSON.parse(original);
      } catch {
        return;
      }
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
    }
    writeAtomically(
      filepath,
      stringifyJson({ ...data, [key]: value }, original)
    );
  } catch (error) {
    logger.debug(
      `Could not update the ${key} section of ${GT_LOCK_FILE}: ${formatDiagnosticErrorDetails(error)}`
    );
  }
}

// ── Lookup helpers ──────────────────────────────────────────────────

export type EntryMap = Map<string, DownloadedVersionEntry>;

export function buildEntryMap(entries: DownloadedVersionEntry[]): EntryMap {
  return new Map(entries.map((e) => [e.fileId, e]));
}

/**
 * Finds or creates an entry, keeping the map and backing array in sync.
 * If the fileId exists but versionId changed, replaces it in-place.
 */
export function findOrCreateEntry(
  entryMap: EntryMap,
  entries: DownloadedVersionEntry[],
  fileId: string,
  versionId: string
): DownloadedVersionEntry {
  const existing = entryMap.get(fileId);
  if (existing) {
    if (existing.versionId === versionId) return existing;
    // Version changed — replace in array and map
    const updated: DownloadedVersionEntry = {
      fileId,
      versionId,
      translations: {},
    };
    const idx = entries.indexOf(existing);
    if (idx !== -1) entries[idx] = updated;
    entryMap.set(fileId, updated);
    return updated;
  }
  const entry: DownloadedVersionEntry = {
    fileId,
    versionId,
    translations: {},
  };
  entries.push(entry);
  entryMap.set(fileId, entry);
  return entry;
}

// ── Staging helpers ─────────────────────────────────────────────────

/**
 * Writes staged file entries into the lockfile.
 * Each entry is marked with `staged: true` and empty translations.
 */
export function writeStagedEntries(
  settings: Settings,
  stagedFiles: { fileId: string; versionId: string; fileName: string }[],
  branchId?: string
): void {
  const { data, entryMap, originalV1 } = readLockfile(settings);

  if (branchId) {
    data.branchId = branchId;
  }

  for (const file of stagedFiles) {
    const entry = findOrCreateEntry(
      entryMap,
      data.entries,
      file.fileId,
      file.versionId
    );
    entry.fileName = file.fileName;
    entry.staged = true;
  }

  writeLockfile(data, originalV1);
}

/**
 * Reads staged entries from the lockfile.
 * Returns the same shape as FileTranslationData for compatibility
 * with the download workflow.
 */
export function getStagedEntriesFromLockfile(
  settings: Settings
): Record<string, { versionId: string; fileName: string }> {
  const { data } = readLockfile(settings);
  const result: Record<string, { versionId: string; fileName: string }> = {};

  for (const entry of data.entries) {
    if (entry.staged && entry.fileName) {
      result[entry.fileId] = {
        versionId: entry.versionId,
        fileName: entry.fileName,
      };
    }
  }

  return result;
}
