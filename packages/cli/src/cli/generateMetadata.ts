import path from 'node:path';
import type { DataFormat } from '@generaltranslation/format';
import type { Updates } from 'generaltranslation';
import { findFilepath } from '../fs/findFilepath.js';
import { resolveLocaleFiles } from '../fs/config/parseFilesConfig.js';
import type { Settings } from '../types/index.js';

export type SourceMetadataOccurrence = {
  id?: string;
  filePaths?: string[];
};

export type SourceMetadataEntry = {
  dataFormat: DataFormat;
  id?: string;
  context?: string;
  maxChars?: number;
  filePaths?: string[];
  occurrences?: SourceMetadataOccurrence[];
};

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalizeFilePath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

/** Derives the adjacent `<source>.metadata.json` path from a source catalog path. */
export function deriveMetadataPath(sourceFile: string): string {
  return /\.json$/i.test(sourceFile)
    ? `${sourceFile.slice(0, -5)}.metadata.json`
    : `${sourceFile}.metadata.json`;
}

/** Resolves the active dictionary path using the same precedence as inline scanning. */
export function resolveDictionaryPath(
  optionDictionary?: string,
  configDictionary?: string
): string | undefined {
  return (
    optionDictionary ||
    configDictionary ||
    findFilepath([
      './dictionary.js',
      './src/dictionary.js',
      './dictionary.json',
      './src/dictionary.json',
      './dictionary.ts',
      './src/dictionary.ts',
    ]) ||
    undefined
  );
}

/**
 * Checks that source-only output paths do not collide with each other, any
 * target locale catalog, the active config file, a dictionary input, or any
 * configured file-translation source. Returns the first conflict, if any.
 */
export function findSourceOnlyOutputConflict(
  outputs: readonly string[],
  settings: Pick<Settings, 'config' | 'defaultLocale' | 'locales' | 'files'>,
  dictionaryPath?: string
): { outputPath: string; reason: string } | undefined {
  const resolvedOutputs = outputs.map((file) => path.resolve(file));
  if (
    resolvedOutputs.length === 2 &&
    resolvedOutputs[0] === resolvedOutputs[1]
  ) {
    return {
      outputPath: outputs[1]!,
      reason: 'it resolves to the same path as the source catalog',
    };
  }

  const protectedPaths = new Map<string, string>();
  const protect = (filePath: string, reason: string) => {
    const resolved = path.resolve(filePath);
    if (!protectedPaths.has(resolved)) {
      protectedPaths.set(resolved, reason);
    }
  };
  if (settings.config) {
    protect(settings.config, 'it matches the gt.config.json file');
  }
  if (dictionaryPath) {
    protect(dictionaryPath, 'it matches the dictionary input file');
  }
  for (const locale of settings.locales ?? []) {
    if (locale === settings.defaultLocale) continue;
    const targetFile = resolveLocaleFiles(
      settings.files.placeholderPaths,
      locale
    ).gt;
    if (targetFile) {
      protect(
        targetFile,
        `it collides with the target locale "${locale}" output path`
      );
    }
  }
  for (const [fileType, paths] of Object.entries(
    settings.files.resolvedPaths ?? {}
  )) {
    if (fileType === 'gt' || !Array.isArray(paths)) continue;
    for (const inputFile of paths) {
      protect(inputFile, `it matches a configured ${fileType} source file`);
    }
  }

  for (let i = 0; i < outputs.length; i++) {
    const reason = protectedPaths.get(resolvedOutputs[i]!);
    if (reason) {
      return { outputPath: outputs[i]!, reason };
    }
  }
  return undefined;
}

/**
 * Builds the hash-keyed companion metadata map aligned to `keyOrder`.
 *
 * Uses the simple single-entry shape when a hash has at most one distinct `id`
 * group (merging and sorting `filePaths`). When a hash repeats across distinct
 * `id` values or mixes named and anonymous occurrences, omits the ambiguous
 * top-level `id` and records deterministic `occurrences` sorted by `id`
 * (named entries first in code-unit order, anonymous last).
 */
export function buildSourceMetadata(
  updates: Updates,
  keyOrder: readonly string[]
): Record<string, SourceMetadataEntry> {
  type HashAccumulator = {
    dataFormat: DataFormat;
    context?: string;
    maxChars?: number;
    allFilePaths: Set<string>;
    byId: Map<string | undefined, Set<string>>;
  };

  const byHash = new Map<string, HashAccumulator>();

  for (const update of updates) {
    const hash = update.metadata.hash;
    if (!hash) continue;

    let acc = byHash.get(hash);
    if (!acc) {
      acc = {
        dataFormat: update.dataFormat,
        ...(typeof update.metadata.context === 'string' &&
          update.metadata.context.length > 0 && {
            context: update.metadata.context,
          }),
        ...(typeof update.metadata.maxChars === 'number' && {
          maxChars: update.metadata.maxChars,
        }),
        allFilePaths: new Set(),
        byId: new Map(),
      };
      byHash.set(hash, acc);
    }

    const id =
      typeof update.metadata.id === 'string' && update.metadata.id.length > 0
        ? update.metadata.id
        : undefined;
    let idPaths = acc.byId.get(id);
    if (!idPaths) {
      idPaths = new Set();
      acc.byId.set(id, idPaths);
    }

    if (Array.isArray(update.metadata.filePaths)) {
      for (const rawPath of update.metadata.filePaths) {
        if (typeof rawPath !== 'string' || rawPath.length === 0) continue;
        const normalized = normalizeFilePath(rawPath);
        acc.allFilePaths.add(normalized);
        idPaths.add(normalized);
      }
    }
  }

  const result: Record<string, SourceMetadataEntry> = {};

  for (const hash of keyOrder) {
    const acc = byHash.get(hash);
    if (!acc) continue;

    const sortedAllPaths = [...acc.allFilePaths].sort(compareStrings);
    const singleId =
      acc.byId.size <= 1 ? acc.byId.keys().next().value : undefined;
    const entry: SourceMetadataEntry = {
      dataFormat: acc.dataFormat,
      ...(singleId !== undefined && { id: singleId }),
      ...(acc.context !== undefined && { context: acc.context }),
      ...(acc.maxChars !== undefined && { maxChars: acc.maxChars }),
      ...(sortedAllPaths.length > 0 && { filePaths: sortedAllPaths }),
    };

    if (acc.byId.size <= 1) {
      result[hash] = entry;
      continue;
    }

    const sortedGroups = [...acc.byId.entries()].sort(([idA], [idB]) => {
      if (idA === undefined) return 1;
      if (idB === undefined) return -1;
      return compareStrings(idA, idB);
    });

    entry.occurrences = sortedGroups.map(([id, paths]) => {
      const sortedPaths = [...paths].sort(compareStrings);
      return {
        ...(id !== undefined && { id }),
        ...(sortedPaths.length > 0 && { filePaths: sortedPaths }),
      };
    });

    result[hash] = entry;
  }

  return result;
}
