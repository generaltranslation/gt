import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { PreparedRef } from './refs.ts';
import type { Benchmark, Measure, RefName } from './types.ts';

/** A work dir's completed build: the refs its apps were built from, the benchmarks they hold, and why the others could not be built. */
export type SavedBuild = {
  refs: Record<RefName, PreparedRef>;
  benchmarks: string[];
  unavailable: Record<string, string>;
  /** Each built benchmark's measures, which a replay must match. */
  measures: Record<string, Measure[]>;
};

function savedBuildPath(workDir: string): string {
  return join(workDir, 'build.json');
}

export function forgetSavedBuild(workDir: string): void {
  rmSync(savedBuildPath(workDir), { force: true });
}

/** Bumped whenever `SavedBuild` or the apps it describes change shape, so a replay never reads an older work dir. */
const savedBuildVersion = 2;

export function saveBuild(workDir: string, build: SavedBuild): void {
  writeFileSync(
    savedBuildPath(workDir),
    JSON.stringify({ version: savedBuildVersion, ...build })
  );
}

function withSortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withSortedKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [
          key,
          withSortedKeys((value as Record<string, unknown>)[key]),
        ])
    );
  }
  return value;
}

export function readSavedBuild(
  workDir: string,
  benchmarks: Benchmark[]
): SavedBuild {
  const benchmarkIds = benchmarks.map((benchmark) => benchmark.id);
  const path = savedBuildPath(workDir);
  if (!existsSync(path)) {
    throw new Error(
      `${workDir} holds no completed build; run without --skip-build`
    );
  }
  const { version, ...build } = JSON.parse(readFileSync(path, 'utf8')) as {
    version?: number;
  } & SavedBuild;
  if (version !== savedBuildVersion) {
    throw new Error(
      `The build in ${workDir} was saved by an older harness; run without --skip-build`
    );
  }
  const missing = benchmarkIds.filter(
    (id) => !build.benchmarks.includes(id) && !(id in build.unavailable)
  );
  if (missing.length > 0) {
    throw new Error(
      `The build in ${workDir} has no ${missing.join(', ')}; run without --skip-build`
    );
  }
  const changed = benchmarks.filter(
    ({ id, measures }) =>
      build.benchmarks.includes(id) &&
      JSON.stringify(withSortedKeys(measures)) !==
        JSON.stringify(withSortedKeys(build.measures[id]))
  );
  if (changed.length > 0) {
    throw new Error(
      `${changed.map(({ id }) => id).join(', ')} changed since the build in ${workDir}; run without --skip-build`
    );
  }
  return build;
}

/** Claims `workDir` by listening on a port derived from it, which only one process can hold and which the OS frees when that process ends; throws when another run holds it. */
export async function lockWorkDir(
  workDir: string
): Promise<() => Promise<void>> {
  mkdirSync(workDir, { recursive: true });
  const digest = createHash('sha256').update(realpathSync(workDir)).digest();
  const port = 20_000 + (digest.readUInt32BE(0) % 10_000);
  const server = createServer();
  try {
    await new Promise<void>((done, fail) => {
      server.once('error', fail);
      server.listen(port, '127.0.0.1', done);
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
    throw new Error(
      `Another run is using ${workDir} (port ${port} is taken); wait for it or pass another --work-dir`
    );
  }
  server.unref();
  return () => new Promise((done) => server.close(() => done()));
}
