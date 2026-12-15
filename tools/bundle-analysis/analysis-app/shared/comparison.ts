import { compareFiles, gtBytes, packageSizes } from './summary.ts';
import type { BundleKind } from './types.ts';

export interface SnapshotBundle {
  example: string;
  kind: BundleKind;
  totalBytes: number;
  gzipBytes: number;
  unmappedBytes: number;
  modules: [pkg: string, path: string, bytes: number][];
}

export interface Snapshot {
  sha: string;
  bundles: SnapshotBundle[];
}

export interface Comparison {
  base: Snapshot;
  head: Snapshot;
}

function expand(bundle: SnapshotBundle) {
  const modules = bundle.modules.map(([pkg, path, bytes]) => ({
    id: `${pkg}/${path}`,
    pkg,
    path,
    bytes,
    gt: true,
  }));
  return { ...bundle, modules };
}

export function compare(base: Snapshot, head: Snapshot) {
  if (head.bundles.length !== base.bundles.length)
    throw new Error('Bundle sets differ');
  return head.bundles
    .map((current) => {
      const { example, kind } = current;
      const previous = base.bundles.find(
        (b) => b.example === example && b.kind === kind
      );
      if (!previous) throw new Error(`Missing base for ${example} ${kind}`);
      const before = expand(previous);
      const after = expand(current);
      const files = compareFiles(after, before).sort(
        (a, b) => b.after - a.after || b.before - a.before
      );
      const from = new Map(packageSizes(before).map((p) => [p.name, p.bytes]));
      const to = new Map(packageSizes(after).map((p) => [p.name, p.bytes]));
      const packages = Array.from(
        new Set([...from.keys(), ...to.keys()]),
        (name) => ({
          name,
          before: from.get(name) ?? 0,
          after: to.get(name) ?? 0,
        })
      ).sort(
        (a, b) =>
          Math.abs(b.after - b.before) - Math.abs(a.after - a.before) ||
          b.after - a.after
      );
      return {
        example,
        kind,
        base: before,
        head: after,
        delta: gtBytes(after) - gtBytes(before),
        packages,
        files,
      };
    })
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}

export type Row = ReturnType<typeof compare>[number];
