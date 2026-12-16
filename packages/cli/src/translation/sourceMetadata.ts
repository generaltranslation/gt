import type { Updates } from 'generaltranslation';
import { toLockPath as projectRelativePath } from '../extraction/cache/cacheInputs.js';
import type { MetadataLeaf } from '../formats/parseKeyedMetadata.js';

type Update = Updates[number];

export type OnSourceEntry = (
  metadata: Pick<Update['metadata'], 'hash' | 'id' | 'requiresReview'>
) => void;

type SourceEntryMetadata = MetadataLeaf &
  Pick<Update, 'dataFormat'> &
  Pick<Update['metadata'], 'id' | 'requiresReview' | 'filePaths'> & {
    ids?: string[];
  };

export class SourceMetadata {
  private readonly sites = new Map<
    string,
    Map<string | undefined, boolean | undefined>
  >();
  private invalidIds?: ReadonlySet<string>;

  /** The extractors merge equal hashes before returning their updates. */
  readonly record: OnSourceEntry = ({ hash, id, requiresReview }) => {
    if (!hash || (id && this.invalidIds?.has(id))) return;
    let sites = this.sites.get(hash);
    if (!sites) {
      sites = new Map();
      this.sites.set(hash, sites);
    }
    sites.set(
      id,
      sites.has(id)
        ? mergeReview(sites.get(id), requiresReview)
        : requiresReview
    );
  };

  validateAdditionalIds(
    validate: (id: string, hash: string) => void,
    invalidIds: ReadonlySet<string>
  ) {
    for (const [hash, sites] of this.sites) {
      for (const id of sites.keys()) {
        if (id && !invalidIds.has(id)) validate(id, hash);
      }
    }
    if (!invalidIds.size) return;
    this.invalidIds = invalidIds;
    for (const sites of this.sites.values()) {
      for (const id of sites.keys()) {
        if (id && invalidIds.has(id)) sites.delete(id);
      }
    }
  }

  hasValidSite(hash: string): boolean {
    return Boolean(this.sites.get(hash)?.size);
  }

  collect(
    updates: Updates,
    saved: Record<string, unknown> | null,
    skippedFiles: string[]
  ): Record<string, SourceEntryMetadata> {
    const result: Record<string, SourceEntryMetadata> = {};
    for (const { dataFormat, metadata } of updates) {
      const { hash, context, maxChars, filePaths } = metadata;
      if (!hash) continue;
      // Dictionaries reach this step without going through an inline extractor.
      this.record(metadata);
      const entry = (result[hash] ??= {
        dataFormat,
        ...(context && { context }),
        ...(maxChars != null && { maxChars }),
      });
      const paths = mergePaths(entry.filePaths, filePaths);
      if (paths) entry.filePaths = paths;
      const sourceCode = metadata.sourceCode as MetadataLeaf['sourceCode'];
      if (sourceCode) {
        entry.sourceCode = mergeSourceCode(entry.sourceCode, sourceCode);
      }
    }
    if (saved) {
      const skipped = new Set(skippedFiles.map(projectRelativePath));
      for (const [hash, entry] of Object.entries(result)) {
        const previous = saved[hash] as SourceEntryMetadata | undefined;
        if (!Array.isArray(previous?.filePaths)) continue;
        const paths = previous.filePaths.filter((file) => skipped.has(file));
        if (!paths.length) continue;
        entry.filePaths = mergePaths(entry.filePaths, paths);
        for (const file of paths) {
          const snippets = previous.sourceCode?.[file];
          if (Array.isArray(snippets)) {
            (entry.sourceCode ??= {})[file] ??= snippets;
          }
        }
        // Saved IDs and review flags belong to the shared hash, without a per-file mapping.
        const { id, ids, requiresReview } = previous;
        this.record({ hash, id, requiresReview });
        if (Array.isArray(ids)) {
          for (const other of ids)
            this.record({ hash, id: other, requiresReview });
        }
      }
    }
    for (const [hash, sites] of this.sites) {
      const entry = result[hash];
      if (!entry || !sites.size) continue;
      const sorted = [...sites.keys()].filter((id) => id !== undefined).sort();
      const requiresReview = [...sites.values()].reduce(mergeReview);
      if (sorted[0]) entry.id = sorted[0];
      if (sorted.length > 1) entry.ids = sorted;
      if (requiresReview !== undefined) entry.requiresReview = requiresReview;
    }
    return result;
  }
}

// A single opt-out cannot override another site's inherited review setting.
function mergeReview(left: boolean | undefined, right: boolean | undefined) {
  if (left === right) return left;
  return left || right ? true : undefined;
}

function mergePaths(
  current: string[] | undefined,
  next: unknown
): string[] | undefined {
  const merged = new Set(current);
  if (Array.isArray(next)) {
    for (const file of next) merged.add(projectRelativePath(file));
  }
  return merged.size > 0 ? [...merged].sort() : undefined;
}

function mergeSourceCode(
  current: MetadataLeaf['sourceCode'],
  next: NonNullable<MetadataLeaf['sourceCode']>
): NonNullable<MetadataLeaf['sourceCode']> {
  const merged = { ...current };
  for (const [file, entries] of Object.entries(next)) {
    const key = projectRelativePath(file);
    merged[key] = [...(merged[key] ?? []), ...entries];
  }
  return merged;
}
