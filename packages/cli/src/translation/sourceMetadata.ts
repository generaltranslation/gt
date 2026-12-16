import type { Updates } from 'generaltranslation';
import { toLockPath as projectRelativePath } from '../extraction/cache/cacheInputs.js';
import type { MetadataLeaf } from '../formats/parseKeyedMetadata.js';

type Update = Updates[number];

export type OnSourceEntry = (
  metadata: Pick<
    Update['metadata'],
    'hash' | 'id' | 'requiresReview' | 'filePaths' | 'sourceCode'
  >
) => void;

type SourceEntryMetadata = MetadataLeaf &
  Pick<Update, 'dataFormat'> &
  Pick<Update['metadata'], 'id' | 'requiresReview' | 'filePaths'> & {
    ids?: string[];
  };

type Site = Pick<
  SourceEntryMetadata,
  'requiresReview' | 'filePaths' | 'sourceCode'
>;

export class SourceMetadata {
  private readonly sites = new Map<string, Map<string | undefined, Site>>();

  constructor(readonly path: string) {}

  /** The extractors merge equal hashes before returning their updates. */
  readonly record: OnSourceEntry = ({
    hash,
    id,
    requiresReview,
    filePaths,
    sourceCode,
  }) => {
    if (!hash) return;
    let sites = this.sites.get(hash);
    if (!sites) {
      sites = new Map();
      this.sites.set(hash, sites);
    }
    const key = id || undefined;
    let site = sites.get(key);
    if (site) {
      site.requiresReview = mergeReview(site.requiresReview, requiresReview);
    } else {
      site = { requiresReview };
      sites.set(key, site);
    }
    // Extractors can mutate the original paths and snippet arrays during deduplication.
    if (filePaths) (site.filePaths ??= []).push(...filePaths);
    if (sourceCode) {
      mergeSourceCode(site, sourceCode as NonNullable<Site['sourceCode']>);
    }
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
    source: Record<string, unknown>,
    saved: Record<string, unknown> | null,
    skippedFiles: string[]
  ): Record<string, SourceEntryMetadata> {
    const result: Record<string, SourceEntryMetadata> = {};
    for (const { dataFormat, metadata } of updates) {
      const { hash, context, maxChars } = metadata;
      if (!hash) continue;
      result[hash] ??= {
        dataFormat,
        ...(context && { context }),
        ...(maxChars != null && { maxChars }),
      };
    }
    for (const [hash, sites] of this.sites) {
      const entry = result[hash];
      if (!entry || !sites.size) continue;
      const ids = [...sites.keys()].filter((id) => id !== undefined);
      setIds(entry, ids);
      const locations = [...sites.values()];
      const requiresReview = locations
        .map((site) => site.requiresReview)
        .reduce(mergeReview);
      if (requiresReview !== undefined) entry.requiresReview = requiresReview;
      const paths = locations.flatMap((site) => site.filePaths ?? []);
      if (paths.length) entry.filePaths = mergePaths([], paths);
      for (const site of locations) {
        if (site.sourceCode) mergeSourceCode(entry, site.sourceCode);
      }
    }
    if (saved) {
      const skipped = new Set(skippedFiles.map(projectRelativePath));
      const claimed = new Set<string>();
      for (const sites of this.sites.values()) {
        for (const id of sites.keys()) if (id) claimed.add(id);
      }
      for (const [hash, value] of Object.entries(saved)) {
        if (!Object.hasOwn(source, hash)) continue;
        const previous = value as SourceEntryMetadata;
        const current = result[hash];
        if (current) {
          if (!Array.isArray(previous?.filePaths)) continue;
          const paths = previous.filePaths.filter((file) => skipped.has(file));
          if (!paths.length) continue;
          current.filePaths = mergePaths(current.filePaths ?? [], paths);
          for (const file of paths) {
            const snippets = previous.sourceCode?.[file];
            if (Array.isArray(snippets)) {
              (current.sourceCode ??= {})[file] ??= snippets;
            }
          }
          current.requiresReview = mergeReview(
            current.requiresReview,
            previous.requiresReview
          );
        }
        // A renamed message can retain its ID while its old hash survives a partial scan.
        const ids = current?.ids ?? (current?.id ? [current.id] : []);
        const previousIds = Array.isArray(previous?.ids)
          ? previous.ids
          : [previous?.id];
        for (const id of previousIds) {
          if (id && !claimed.has(id)) {
            ids.push(id);
            claimed.add(id);
          }
        }
        const entry = (result[hash] ??= { ...previous });
        setIds(entry, ids);
      }
    }
    return result;
  }
}

function setIds(entry: SourceEntryMetadata, ids: string[]) {
  ids.sort();
  entry.id = ids[0];
  entry.ids = ids.length > 1 ? ids : undefined;
}

// A single opt-out cannot override another site's inherited review setting.
function mergeReview(left: boolean | undefined, right: boolean | undefined) {
  if (left === right) return left;
  return left || right ? true : undefined;
}

function mergePaths(current: string[], next: string[]): string[] {
  return [...new Set([...current, ...next.map(projectRelativePath)])].sort();
}

function mergeSourceCode(
  entry: Site,
  next: NonNullable<Site['sourceCode']>
): void {
  const sourceCode = (entry.sourceCode ??= {});
  for (const [file, snippets] of Object.entries(next)) {
    const key = projectRelativePath(file);
    (sourceCode[key] ??= []).push(...snippets);
  }
}
