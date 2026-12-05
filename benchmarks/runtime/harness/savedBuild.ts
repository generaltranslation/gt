import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PreparedRef } from './refs.ts';
import type { RefName } from './types.ts';

/** A work dir's completed build: the refs its apps were built from and the benchmarks they hold. */
export type SavedBuild = {
  refs: Record<RefName, PreparedRef>;
  benchmarks: string[];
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
  const missing = benchmarkIds.filter((id) => !build.benchmarks.includes(id));
  if (missing.length > 0) {
    throw new Error(
      `The build in ${workDir} has no ${missing.join(', ')}; run without --skip-build`
    );
  }
  return build;
}
