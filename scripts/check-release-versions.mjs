#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function runGit(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

export function parseStableVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return match?.slice(1).map(Number);
}

export function compareVersions(left, right) {
  const leftParts = parseStableVersion(left);
  const rightParts = parseStableVersion(right);

  if (!leftParts || !rightParts) return undefined;

  for (let index = 0; index < leftParts.length; index++) {
    if (leftParts[index] !== rightParts[index]) {
      return leftParts[index] - rightParts[index];
    }
  }
  return 0;
}

export function isVersionCurrentForLatest(version, latest) {
  if (!latest) return false;
  const comparison = compareVersions(version, latest);
  if (comparison !== undefined) return comparison >= 0;
  return version === latest;
}

export function parseRemoteTagTargets(output) {
  const peeled = new Map();
  const direct = new Map();

  for (const line of output.split('\n')) {
    if (!line) continue;
    const [sha, ref] = line.split('\t');
    if (!sha || !ref?.startsWith('refs/tags/')) continue;

    if (ref.endsWith('^{}')) {
      peeled.set(ref.slice('refs/tags/'.length, -3), sha);
    } else {
      direct.set(ref.slice('refs/tags/'.length), sha);
    }
  }

  const targets = new Map(direct);
  for (const [tag, sha] of peeled) {
    targets.set(tag, sha);
  }
  return targets;
}

export function findTagsPointingAtCommit(
  headSha,
  candidateTags,
  { cwd = process.cwd(), remote = 'origin', git = runGit } = {}
) {
  if (candidateTags.length === 0) return new Set();

  const localTags = new Set(
    git(['tag', '--points-at', headSha], cwd).split('\n').filter(Boolean)
  );
  const matched = new Set(candidateTags.filter((tag) => localTags.has(tag)));
  const missing = candidateTags.filter((tag) => !matched.has(tag));

  if (missing.length > 0 && remote) {
    const remotes = git(['remote'], cwd).split('\n').filter(Boolean);
    if (remotes.includes(remote)) {
      const refPatterns = missing.flatMap((tag) => [
        `refs/tags/${tag}`,
        `refs/tags/${tag}^{}`,
      ]);
      const remoteTargets = parseRemoteTagTargets(
        git(['ls-remote', '--tags', remote, ...refPatterns], cwd)
      );
      for (const tag of missing) {
        if (remoteTargets.get(tag) === headSha) {
          matched.add(tag);
        }
      }
    }
  }

  return matched;
}

export async function validateReleaseVersions({
  base = 'HEAD^',
  head = 'HEAD',
  cwd = process.cwd(),
  remote = 'origin',
  fetchImpl = fetch,
  git = runGit,
} = {}) {
  const changedManifests = git(
    [
      'diff',
      '--name-only',
      '--diff-filter=AM',
      base,
      head,
      '--',
      'packages/*/package.json',
    ],
    cwd
  )
    .split('\n')
    .filter(Boolean);

  const errors = [];

  const packageManifests = git(
    ['ls-tree', '-r', '--name-only', head, '--', 'packages'],
    cwd
  )
    .split('\n')
    .filter((manifestPath) =>
      /^packages\/[^/]+\/package\.json$/.test(manifestPath)
    )
    .map((manifestPath) => ({
      path: manifestPath,
      manifest: JSON.parse(git(['show', `${head}:${manifestPath}`], cwd)),
    }));

  const workspacePackages = new Map(
    packageManifests
      .filter(({ manifest }) => manifest.name)
      .map(({ manifest }) => [manifest.name, manifest])
  );

  for (const { path: manifestPath, manifest } of packageManifests) {
    for (const peerName of Object.keys(manifest.peerDependencies ?? {})) {
      if (!workspacePackages.has(peerName)) continue;

      const workspaceRange =
        manifest.dependencies?.[peerName] ??
        manifest.devDependencies?.[peerName] ??
        manifest.optionalDependencies?.[peerName];

      if (!workspaceRange?.startsWith('workspace:')) {
        errors.push(
          `${manifest.name} declares internal peer ${peerName} without a workspace dependency in ${manifestPath}`
        );
      }
    }
  }

  const alreadyPublished = [];

  for (const manifestPath of changedManifests) {
    const manifest = JSON.parse(git(['show', `${head}:${manifestPath}`], cwd));
    if (manifest.private || !manifest.name || !manifest.version) continue;

    const registryUrl = `https://registry.npmjs.org/${encodeURIComponent(manifest.name)}`;
    const response = await fetchImpl(registryUrl);

    if (response.status === 404) continue;
    if (!response.ok) {
      throw new Error(
        `Failed to read npm metadata for ${manifest.name}: ${response.status}`
      );
    }

    const metadata = await response.json();
    const latest = metadata['dist-tags']?.latest;
    const versionComparison = latest
      ? compareVersions(manifest.version, latest)
      : undefined;

    if (metadata.versions?.[manifest.version]) {
      if (versionComparison !== undefined && versionComparison < 0) {
        errors.push(
          `${manifest.name}@${manifest.version} is superseded by npm latest ${latest}`
        );
      } else {
        alreadyPublished.push(`${manifest.name}@${manifest.version}`);
      }
      continue;
    }

    if (versionComparison !== undefined && versionComparison <= 0) {
      errors.push(
        `${manifest.name}@${manifest.version} does not advance npm latest ${latest}`
      );
    }
  }

  let alreadyTaggedCount = 0;

  if (alreadyPublished.length > 0) {
    // Allow packages already tagged on head so retrying a partially published release works.
    const headSha = git(['rev-parse', `${head}^{commit}`], cwd);
    const taggedAtHead = findTagsPointingAtCommit(headSha, alreadyPublished, {
      cwd,
      remote,
      git,
    });
    for (const tag of alreadyPublished) {
      if (taggedAtHead.has(tag)) {
        alreadyTaggedCount++;
      } else {
        errors.push(`${tag} is already published`);
      }
    }
  }

  return {
    changedCount: changedManifests.length,
    alreadyTaggedCount,
    errors,
  };
}

export async function run(options = {}) {
  const { changedCount, alreadyTaggedCount, errors } =
    await validateReleaseVersions(options);

  if (errors.length > 0) {
    console.error('Release version validation failed:');
    for (const error of errors) console.error(`- ${error}`);
    return 1;
  }

  const retryNote =
    alreadyTaggedCount > 0
      ? ` (${alreadyTaggedCount} already published from this commit)`
      : '';
  process.stdout.write(
    `Validated ${changedCount} changed package version${changedCount === 1 ? '' : 's'}${retryNote}.\n`
  );
  return 0;
}

const executedFile = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href
  : undefined;
if (executedFile === import.meta.url) {
  process.exitCode = await run({
    base: process.argv[2] ?? 'HEAD^',
    head: process.argv[3] ?? 'HEAD',
  });
}
