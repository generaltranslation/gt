#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const backport = process.argv[2] === '--backport';
const [base = 'HEAD^', head = 'HEAD'] = process.argv.slice(backport ? 3 : 2);
const publishedTags = [];

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function parseStableVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return match?.slice(1).map(Number);
}

const errors = [];

const packageManifests = git(
  'ls-tree',
  '-r',
  '--name-only',
  head,
  '--',
  'packages'
)
  .split('\n')
  .filter((path) => /^packages\/[^/]+\/package\.json$/.test(path))
  .map((path) => ({
    path,
    manifest: JSON.parse(git('show', `${head}:${path}`)),
  }));

const workspacePackages = new Map(
  packageManifests
    .filter(({ manifest }) => manifest.name)
    .map(({ manifest }) => [manifest.name, manifest])
);

for (const { path, manifest } of packageManifests) {
  for (const peerName of Object.keys(manifest.peerDependencies ?? {})) {
    if (!workspacePackages.has(peerName)) continue;

    const workspaceRange =
      manifest.dependencies?.[peerName] ??
      manifest.devDependencies?.[peerName] ??
      manifest.optionalDependencies?.[peerName];

    if (!workspaceRange?.startsWith('workspace:')) {
      errors.push(
        `${manifest.name} declares internal peer ${peerName} without a workspace dependency in ${path}`
      );
    }
  }
}

// Changesets publishes every unpublished workspace version, even if its manifest didn't change.
for (const { path, manifest } of packageManifests) {
  const previous = JSON.parse(git('show', `${base}:${path}`));
  if (manifest.private && previous.private) continue;
  const { name, version } = manifest;
  if (backport) {
    if (
      name !== previous.name ||
      version !== previous.version ||
      !!manifest.private !== !!previous.private
    ) {
      errors.push(
        `${path} must keep ${previous.name}@${previous.version} public until the release PR`
      );
    }
    continue;
  }
  const [major, minor, patch] = parseStableVersion(previous.version) ?? [];
  const nextPatch = `${major}.${minor}.${patch + 1}`;

  if (
    name !== previous.name ||
    !parseStableVersion(version) ||
    (version !== previous.version && version !== nextPatch)
  ) {
    errors.push(
      `${path} must keep ${previous.name}@${previous.version} or advance to ${nextPatch}`
    );
    continue;
  }

  const response = await fetch(
    `https://registry.npmjs.org/${encodeURIComponent(name)}`,
    {
      headers: { accept: 'application/vnd.npm.install-v1+json' },
    }
  );
  if (!response.ok) {
    throw new Error(
      `Failed to read npm metadata for ${name}: ${response.status}`
    );
  }

  const metadata = await response.json();
  const legacy = metadata['dist-tags']?.legacy;
  if (!metadata.versions[previous.version]) {
    errors.push(`${name}@${previous.version} is missing from npm`);
  }
  if (version === previous.version) continue;

  if (metadata.versions[version]) {
    if (legacy === version) {
      publishedTags.push(`${name}@${version}`);
    } else {
      errors.push(`${name}@${version} is already published outside legacy`);
    }
  } else if (legacy && legacy !== previous.version) {
    errors.push(`${name}@${version} does not follow npm legacy ${legacy}`);
  }
}

if (errors.length > 0) {
  console.error('Release version validation failed:');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

if (publishedTags.length && process.env.GITHUB_OUTPUT) {
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `published_tags=${JSON.stringify(publishedTags)}\n`
  );
}

process.stdout.write('Validated legacy release versions.\n');
