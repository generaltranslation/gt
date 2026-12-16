import { Updates } from 'generaltranslation';
import { Libraries, type GTLibrary } from '../types/libraries.js';
import type { OnSourceEntry } from '../translation/sourceMetadata.js';
import { hashSource, hashString } from 'generaltranslation/id';
import type { SourceCode } from '../react/jsx/utils/extractSourceCode.js';

/** The hash of an update's content and the metadata that identifies it. */
export function hashUpdate(update: Updates[number]): string {
  return hashSource({
    source: update.source,
    ...(update.metadata.context && { context: update.metadata.context }),
    ...(update.metadata.maxChars != null && {
      maxChars: update.metadata.maxChars,
    }),
    // Only the explicit prop is hash-changing. Config-level review
    // defaults materialize into GTJSON metadata without touching hashes,
    // because the runtime computes lookup hashes from props alone.
    ...(update.metadata.requiresReview === true && {
      requiresReview: true,
    }),
    dataFormat: update.dataFormat,
  });
}

/**
 * Calculate hashes for all updates in parallel
 */
export async function calculateHashes(updates: Updates): Promise<void> {
  await Promise.all(
    updates.map(async (update) => {
      update.metadata.hash = hashUpdate(update);
    })
  );
}

/**
 * Dedupe entries by hash, merging filePaths
 */
export function dedupeUpdates(
  updates: Updates,
  onSourceEntry: OnSourceEntry | undefined,
  pkg: GTLibrary | undefined
): void {
  const mergedByHash = new Map<string, (typeof updates)[number]>();
  const noHashUpdates: (typeof updates)[number][] = [];

  for (const update of updates) {
    const hash = update.metadata.hash;
    if (!hash) {
      noHashUpdates.push(update);
      continue;
    }

    onSourceEntry?.(update.metadata);
    const existing = mergedByHash.get(hash);
    if (!existing) {
      mergedByHash.set(hash, update);
      continue;
    }

    if (
      pkg === Libraries.GT_SVELTE &&
      existing.metadata.requiresReview === false &&
      update.metadata.requiresReview === undefined
    ) {
      delete existing.metadata.requiresReview;
    }

    const existingPaths = Array.isArray(existing.metadata.filePaths)
      ? existing.metadata.filePaths.slice()
      : [];
    const newPaths = Array.isArray(update.metadata.filePaths)
      ? update.metadata.filePaths
      : [];

    for (const p of newPaths) {
      if (!existingPaths.includes(p)) {
        existingPaths.push(p);
      }
    }

    if (existingPaths.length) {
      existing.metadata.filePaths = existingPaths;
    }

    // Merge sourceCode entries
    const newSourceCode = update.metadata.sourceCode as
      | Record<string, SourceCode[]>
      | undefined;
    if (newSourceCode && typeof newSourceCode === 'object') {
      if (!existing.metadata.sourceCode) {
        existing.metadata.sourceCode = {};
      }
      const existingSourceCode = existing.metadata.sourceCode as Record<
        string,
        SourceCode[]
      >;
      for (const [file, entries] of Object.entries(newSourceCode)) {
        if (!existingSourceCode[file]) {
          existingSourceCode[file] = [];
        }
        existingSourceCode[file].push(...entries);
      }
    }
  }

  const mergedUpdates = [...mergedByHash.values(), ...noHashUpdates];
  updates.splice(0, updates.length, ...mergedUpdates);
}

/**
 * Mark derive updates as related by attaching a shared id to derive content.
 * Id is calculated as the hash of the derive children's combined hashes.
 */
export function linkDeriveUpdates(updates: Updates): void {
  const temporaryDeriveIdToUpdates = updates.reduce(
    (acc: Record<string, Updates[number][]>, update: Updates[number]) => {
      if (update.metadata.staticId) {
        (acc[update.metadata.staticId] ??= []).push(update);
      }
      return acc;
    },
    {} as Record<string, Updates[number][]>
  );

  Object.values(temporaryDeriveIdToUpdates).forEach((deriveUpdates) => {
    const hashes = deriveUpdates
      .map((update) => update.metadata.hash)
      .sort()
      .join('-');
    const sharedDeriveId = hashString(hashes);
    deriveUpdates.forEach((update) => {
      update.metadata.staticId = sharedDeriveId;
    });
  });
}
