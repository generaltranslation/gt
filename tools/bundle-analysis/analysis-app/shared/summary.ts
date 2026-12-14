import type { BundleReport, ModuleSize } from './types.ts';

/** Bytes that GT packages contribute to a bundle. */
export function gtBytes(report: Pick<BundleReport, 'modules'>): number {
  return report.modules.reduce(
    (sum, module) => sum + (module.gt ? module.bytes : 0),
    0
  );
}

export interface PackageSize {
  name: string;
  gt: boolean;
  bytes: number;
  files: number;
}

/** Module sizes rolled up by package, largest first. */
export function packageSizes(
  report: Pick<BundleReport, 'modules'>
): PackageSize[] {
  const packages = new Map<string, PackageSize>();
  for (const module of report.modules) {
    const entry = packages.get(module.pkg) ?? {
      name: module.pkg,
      gt: module.gt,
      bytes: 0,
      files: 0,
    };
    entry.bytes += module.bytes;
    entry.files += 1;
    packages.set(module.pkg, entry);
  }
  return [...packages.values()].sort((a, b) => b.bytes - a.bytes);
}

export interface FileChange {
  package: string;
  path: string;
  gt: boolean;
  before: number;
  after: number;
  change: number;
}

export function compareFiles(
  current: Pick<BundleReport, 'modules'>,
  previous: Pick<BundleReport, 'modules'>
): FileChange[] {
  const before = new Map<string, ModuleSize>(
    previous.modules.map((module) => [module.id, module])
  );
  const after = new Map<string, ModuleSize>(
    current.modules.map((module) => [module.id, module])
  );
  const files: FileChange[] = [];
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(id);
    const b = after.get(id);
    const change = (b?.bytes ?? 0) - (a?.bytes ?? 0);
    const module = (b ?? a)!; // The ID comes from the union of both maps.
    files.push({
      package: module.pkg,
      path: module.path,
      gt: module.gt,
      before: a?.bytes ?? 0,
      after: b?.bytes ?? 0,
      change,
    });
  }
  return files;
}

/** Files whose size changed between two builds, largest change first. */
export function diffBundles(
  current: Pick<BundleReport, 'totalBytes' | 'modules'>,
  previous: Pick<BundleReport, 'totalBytes' | 'modules'>
) {
  const files = compareFiles(current, previous)
    .filter((file) => file.change !== 0)
    .sort((x, y) => Math.abs(y.change) - Math.abs(x.change));
  return {
    totalChange: current.totalBytes - previous.totalBytes,
    gtChange: gtBytes(current) - gtBytes(previous),
    files,
  };
}
