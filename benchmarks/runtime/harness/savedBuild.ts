import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import type { PreparedRef } from './refs.ts';
import type { RefName } from './types.ts';

/** A work dir's completed build: the refs its apps were built from, the benchmarks they hold, and why the others could not be built. */
export type SavedBuild = {
  refs: Record<RefName, PreparedRef>;
  benchmarks: string[];
  unavailable: Record<string, string>;
};

function savedBuildPath(workDir: string): string {
  return join(workDir, 'build.json');
}

export function forgetSavedBuild(workDir: string): void {
  rmSync(savedBuildPath(workDir), { force: true });
}

export function saveBuild(workDir: string, build: SavedBuild): void {
  writeFileSync(savedBuildPath(workDir), JSON.stringify(build));
}

export function readSavedBuild(
  workDir: string,
  benchmarkIds: string[]
): SavedBuild {
  const path = savedBuildPath(workDir);
  if (!existsSync(path)) {
    throw new Error(
      `${workDir} holds no completed build; run without --skip-build`
    );
  }
  const build = JSON.parse(readFileSync(path, 'utf8')) as SavedBuild;
  const missing = benchmarkIds.filter(
    (id) => !build.benchmarks.includes(id) && !(id in build.unavailable)
  );
  if (missing.length > 0) {
    throw new Error(
      `The build in ${workDir} has no ${missing.join(', ')}; run without --skip-build`
    );
  }
  return build;
}

/** Claims `workDir` by listening on a port derived from it, which only one process can hold and which the OS frees when that process ends; throws when another run holds it. */
export async function lockWorkDir(
  workDir: string
): Promise<() => Promise<void>> {
  const digest = createHash('sha256').update(resolve(workDir)).digest();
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
