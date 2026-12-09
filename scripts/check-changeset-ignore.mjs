#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function findUnignoredPrivatePackages(manifests, ignored) {
  return manifests
    .filter(
      (manifest) =>
        manifest.private &&
        // An entry may be a glob, which changesets expands with micromatch.
        !ignored.some((pattern) => path.matchesGlob(manifest.name, pattern))
    )
    .map((manifest) => manifest.name)
    .sort();
}

export function listReleasePackages(repositoryRoot = process.cwd()) {
  const readJson = (relativePath) =>
    JSON.parse(readFileSync(path.join(repositoryRoot, relativePath), 'utf8'));
  // Changesets finds packages through the root `workspaces`, not pnpm-workspace.yaml.
  const { workspaces } = readJson('package.json');
  const output = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: repositoryRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  );
  return output
    .split('\0')
    .filter(
      (file) =>
        path.posix.basename(file) === 'package.json' &&
        // A manifest deleted but not yet staged is still listed.
        existsSync(path.join(repositoryRoot, file)) &&
        workspaces.some((pattern) =>
          path.posix.matchesGlob(path.posix.dirname(file), pattern)
        )
    )
    .map(readJson);
}

export function run(repositoryRoot = process.cwd()) {
  const { ignore } = JSON.parse(
    readFileSync(path.join(repositoryRoot, '.changeset/config.json'), 'utf8')
  );
  const manifests = listReleasePackages(repositoryRoot);
  const violations = findUnignoredPrivatePackages(manifests, ignore);
  if (violations.length > 0) {
    console.error(
      `Changeset ignore validation failed: ${violations.length} private package(s) that a release would still version:`
    );
    for (const violation of violations) console.error(`- ${violation}`);
    console.error('Add each one to "ignore" in .changeset/config.json.');
    return 1;
  }

  process.stdout.write(
    `Validated that changesets ignores every private package (${manifests.length} packages checked).\n`
  );
  return 0;
}

const executedFile = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href
  : undefined;
if (executedFile === import.meta.url) {
  process.exitCode = run();
}
