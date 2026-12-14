import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import type { Snapshot, SnapshotBundle } from '../shared/comparison.ts';
import type { BundleReport } from '../shared/types.ts';
import { examples } from './examples.ts';
import { readWorkspacePackages, UNMAPPED } from './workspace.ts';

function packageNames(root?: string) {
  return new Set(readWorkspacePackages(root).map(({ name }) => name));
}

const packages = packageNames();
const builtFile = /^dist\/(?:[\w@-][\w.@-]*\/)*[\w@-][\w.@-]*\.[cm]?js$/;

export function snapshotBundle(
  example: string,
  report: BundleReport
): SnapshotBundle {
  const { kind, totalBytes, gzipBytes } = report;
  const modules = new Map<string, SnapshotBundle['modules'][number]>();
  let unmappedBytes = 0;
  for (const { gt, pkg, path, bytes } of report.modules) {
    if (pkg === UNMAPPED) unmappedBytes += bytes;
    if (!gt) continue;
    // Next embeds an absolute project path in the virtual proxy suffix.
    const file = path.replace(/\/__nextjs-internal-proxy\.mjs .*$/, '');
    assert(
      packages.has(pkg) && builtFile.test(file),
      `Unrecognized GT source in ${example} ${kind}`
    );
    const key = `${pkg}/${file}`;
    const existing = modules.get(key);
    if (existing) existing[2] += bytes;
    else modules.set(key, [pkg, file, bytes]);
  }
  assert(unmappedBytes < totalBytes, `No mapped bytes in ${example} ${kind}`);
  return {
    example,
    kind,
    totalBytes,
    gzipBytes,
    unmappedBytes,
    modules: [...modules.values()],
  };
}

function bytes(value: number) {
  assert(Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000_000);
  return value;
}

// The publisher receives JSON from an untrusted workflow. Reject extra fields at every level.
export function validateSnapshot(input: unknown, allowed = packages): Snapshot {
  const data = input as Snapshot;
  assert(typeof data.sha === 'string' && /^[0-9a-f]{40}$/.test(data.sha));
  assert(Array.isArray(data.bundles) && data.bundles.length > 0);
  const seen = new Set<string>();
  const bundles = data.bundles.map(
    ({ example, kind, totalBytes, gzipBytes, unmappedBytes, modules }) => {
      const app = examples.find(({ id }) => id === example);
      assert(
        app && typeof kind === 'string' && Object.hasOwn(app.collect, kind)
      );
      const key = `${example}/${kind}`;
      assert(!seen.has(key));
      seen.add(key);
      assert(Array.isArray(modules) && modules.length <= 5000);
      const ids = new Set<string>();
      let mapped = 0;
      const rows = modules.map(
        ([pkg, path, size]): SnapshotBundle['modules'][number] => {
          assert(
            allowed.has(pkg) &&
              typeof path === 'string' &&
              path.length <= 256 &&
              builtFile.test(path)
          );
          const id = `${pkg}/${path}`;
          assert(!ids.has(id) && size > 0);
          ids.add(id);
          mapped += bytes(size);
          return [pkg, path, size];
        }
      );
      assert(
        bytes(unmappedBytes) < bytes(totalBytes) &&
          mapped + unmappedBytes <= totalBytes
      );
      return {
        example,
        kind,
        totalBytes,
        gzipBytes: bytes(gzipBytes),
        unmappedBytes,
        modules: rows,
      };
    }
  );
  const snapshot = { sha: data.sha, bundles };
  assert.deepStrictEqual(snapshot, input, 'Unexpected snapshot fields');
  return snapshot;
}

export function readSnapshot(file: string, packagesRoot?: string) {
  assert(statSync(file).size <= 2_000_000, 'Snapshot exceeds 2 MB');
  return validateSnapshot(
    JSON.parse(readFileSync(file, 'utf8')),
    packagesRoot ? packageNames(packagesRoot) : packages
  );
}
