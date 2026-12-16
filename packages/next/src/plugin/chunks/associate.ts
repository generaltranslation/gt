export const readerKinds = ['direct', 'deferred', 'unknown'] as const;
export type Reader = { hash: string; kind: (typeof readerKinds)[number] };
export type Inventory = {
  /** Reads in this physical browser chunk, including every finite variant. */
  client: (file: string, code: string) => Reader[];
  /** Complete server inventory, including messages passed across the RSC boundary. */
  server: Reader[];
};

export type Delivery = {
  segments: Set<string>;
  sites: Set<string>;
  uncovered: boolean;
};

export function delivery(): Delivery {
  return { segments: new Set(), sites: new Set(), uncovered: false };
}

function ancestor(parent: string, entry: string) {
  return parent.endsWith('/layout') && entry.startsWith(parent.slice(0, -6));
}

export function addEntry(
  target: Delivery,
  entry: string,
  segments: Set<string>
) {
  if (
    /^(src\/)?app\/.+/.test(entry) &&
    /\/(layout|page)$/.test(entry) &&
    !/\/(?:@|\(\.)/.test(entry)
  ) {
    const owner = segments.has(entry)
      ? entry
      : [...segments]
          .filter((id) => ancestor(id, entry))
          .sort((a, b) => b.length - a.length)[0];
    if (owner) {
      target.segments.add(owner);
      return;
    }
  }
  target.uncovered = true;
}

export function associate(
  inventory: Map<string, Reader[]>,
  server: Reader[],
  paths: Map<string, Delivery>,
  hashes: Set<string>,
  segments: Set<string>
) {
  const usage = new Map<string, Delivery>();
  const omit = new Set<string>();
  for (const { hash, kind } of server) {
    if (kind === 'direct') omit.add(hash);
    else usage.set(hash, { ...delivery(), uncovered: true });
  }
  for (const [file, readers] of inventory) {
    const consumers = paths.get(file);
    for (const { hash, kind } of readers) {
      const item = usage.get(hash) ?? delivery();
      usage.set(hash, item);
      if (
        kind !== 'direct' ||
        !consumers ||
        consumers.uncovered ||
        (!consumers.segments.size && !consumers.sites.size)
      )
        item.uncovered = true;
      else {
        for (const id of consumers.segments) item.segments.add(id);
        for (const id of consumers.sites) item.sites.add(id);
      }
    }
  }
  const groups = new Map<string, string[]>(
    ['HOISTED', ...segments].map((id) => [id, []])
  );
  const packs = new Map<string, string[]>();
  for (const hash of hashes) {
    const item = usage.get(hash);
    if (!item && omit.has(hash)) continue;
    if (!item || item.uncovered) {
      // HOISTED is always initialized.
      groups.get('HOISTED')!.push(hash);
      continue;
    }
    for (const id of item.segments) {
      // Each owner is an enrolled segment.
      if (
        ![...item.segments].some(
          (parent) => parent !== id && ancestor(parent, id)
        )
      )
        groups.get(id)!.push(hash);
    }
    for (const site of item.sites) {
      const pack = packs.get(site) ?? [];
      pack.push(hash);
      packs.set(site, pack);
    }
  }
  return { groups, packs };
}
