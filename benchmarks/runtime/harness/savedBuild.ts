import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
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

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Claims `workDir` for this process until the returned release runs, or throws when a live run holds it. */
export function lockWorkDir(workDir: string): () => void {
  mkdirSync(workDir, { recursive: true });
  const path = join(workDir, 'run.lock');
  try {
    writeFileSync(path, String(process.pid), { flag: 'wx' });
  } catch {
    const owner = Number(readFileSync(path, 'utf8'));
    if (isRunning(owner)) {
      throw new Error(
        `Another run (pid ${owner}) is using ${workDir}; wait for it or pass another --work-dir`
      );
    }
    writeFileSync(path, String(process.pid));
  }
  return () => rmSync(path, { force: true });
}
