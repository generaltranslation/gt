import type { TranslationEvidenceReport } from '../../experimental/evidence';

export type Delivery = {
  segments: Set<string>;
  sites: Set<string>;
  uncovered: boolean;
};

export function delivery(): Delivery {
  return { segments: new Set(), sites: new Set(), uncovered: false };
}

type SlotHosts = ReadonlyMap<string, ReadonlySet<string>>;

function ancestor(parent: string, entry: string, hosts: SlotHosts) {
  if (!parent.endsWith('/layout')) return false;
  const prefix = parent.slice(0, -6);
  if (!entry.startsWith(prefix)) return false;
  // A host receives named slots beside children, but a strict outer layout receives the host through children.
  const suffix = entry.slice(prefix.length);
  if (!suffix.startsWith('@')) return true;
  return hosts.get(parent)?.has(suffix.slice(1, suffix.indexOf('/'))) === true;
}

function knownRoute(entry: string, hosts: SlotHosts) {
  if (/\/(?:\(\.|_|\.{0,2}\/)|\\/.test(entry)) return false;
  const [base, slot, nested] = entry.split('/@');
  // Next uses a leading %5F for public folders whose URL begins with an underscore.
  if (slot === undefined) return !entry.replaceAll('/%5F', '/').includes('%');
  const name = slot.slice(0, slot.indexOf('/'));
  return (
    !entry.includes('%') &&
    nested === undefined &&
    /^[a-zA-Z_$][\w$]*$/.test(name) &&
    !Object.hasOwn(Object.prototype, name) &&
    ![
      'children',
      'params',
      'searchParams',
      'key',
      'ref',
      'then',
      '$$typeof',
    ].includes(name) &&
    hosts.has(base + '/layout')
  );
}

export function addEntry(
  target: Delivery,
  entry: string,
  segments: Set<string>,
  hosts: SlotHosts
) {
  const notFound = entry.endsWith('/not-found');
  if (
    /^(src\/)?app\/.+/.test(entry) &&
    // Next gives the not-found boundary only to the children router, inside the layout.
    (/\/(layout|page|loading|error)$/.test(entry) ||
      (notFound && !entry.includes('/@'))) &&
    knownRoute(entry, hosts)
  ) {
    const owner = segments.has(entry)
      ? entry
      : [...segments]
          .filter((id) => ancestor(id, entry, hosts))
          .sort((a, b) => b.length - a.length)[0];
    if (owner && !(notFound && /^(?:src\/)?app\/layout$/.test(owner))) {
      target.segments.add(owner);
      return;
    }
  }
  target.uncovered = true;
}

export function associate(
  { client, server, fallback }: TranslationEvidenceReport,
  paths: Map<string, Delivery>,
  hashes: Set<string>,
  segments: Set<string>,
  hosts: SlotHosts
) {
  const usage = new Map<string, Delivery>();
  const omit = new Set<string>();
  for (const readers of server.values()) {
    for (const { hash, kind } of readers) {
      if (kind === 'direct') omit.add(hash);
    }
  }
  // A missing or deferred site takes precedence over every surviving copy of its hash.
  for (const { hash } of fallback)
    usage.set(hash, { ...delivery(), uncovered: true });
  for (const [file, readers] of client) {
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
          (parent) => parent !== id && ancestor(parent, id, hosts)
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
