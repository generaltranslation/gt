#!/usr/bin/env node

// Publishes the `bin` release of gt or gtx-cli, run from the package directory,
// as one npm package per platform binary plus the root package that lists them
// as optional dependencies.

import { spawn } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export const BINARY_DIST_TAG = 'bin';

const BINARY_VERSION_SUFFIX = /-bin\.\d+$/;

// The platforms scripts/build-exe.sh builds; NATIVE_TARGETS in
// src/bin/nativeBinary.ts must match.
export const BINARY_TARGETS = [
  { os: 'darwin', cpu: 'arm64' },
  { os: 'darwin', cpu: 'x64' },
  { os: 'linux', cpu: 'arm64', libc: 'glibc' },
  { os: 'linux', cpu: 'x64', libc: 'glibc' },
  { os: 'win32', cpu: 'x64' },
];

export function targetName(target) {
  return `${target.os}-${target.cpu}`;
}

export function binaryFileName(command, target) {
  return `${command}-${targetName(target)}${target.os === 'win32' ? '.exe' : ''}`;
}

export function platformPackageName(command, target) {
  return `@generaltranslation/${command}-${targetName(target)}`;
}

export function findTarget(name) {
  const target = BINARY_TARGETS.find((target) => targetName(target) === name);
  if (!target) {
    throw new Error(
      `Unknown target "${name}". Targets: ${BINARY_TARGETS.map(targetName).join(', ')}`
    );
  }
  return target;
}

/** The manifest published as `<name>@<version>-bin.0`. */
export function prepareBinaryManifest(manifest) {
  const version = `${manifest.version.replace(BINARY_VERSION_SUFFIX, '')}-bin.0`;
  return {
    ...manifest,
    version,
    bin: 'dist/bin/bin-main.js',
    optionalDependencies: {
      ...manifest.optionalDependencies,
      ...Object.fromEntries(
        BINARY_TARGETS.map((target) => [
          platformPackageName(manifest.name, target),
          version,
        ])
      ),
    },
  };
}

/** Undoes {@link prepareBinaryManifest}; leaves an unprepared manifest as it is. */
export function restoreManifest(manifest) {
  const platformPackages = new Set(
    BINARY_TARGETS.map((target) => platformPackageName(manifest.name, target))
  );
  const { optionalDependencies, ...rest } = manifest;
  const otherOptionalDependencies = Object.entries(
    optionalDependencies ?? {}
  ).filter(([name]) => !platformPackages.has(name));
  return {
    ...rest,
    version: manifest.version.replace(BINARY_VERSION_SUFFIX, ''),
    bin: 'bin/main.js',
    ...(otherOptionalDependencies.length > 0 && {
      optionalDependencies: Object.fromEntries(otherOptionalDependencies),
    }),
  };
}

/** Writes a package per target into `outDir`, or nothing when a binary is missing from `<packageDir>/binaries`. */
export function stagePlatformPackages({
  packageDir,
  manifest,
  outDir,
  targets = BINARY_TARGETS,
}) {
  const command = manifest.name;
  const binariesDir = path.join(packageDir, 'binaries');
  const missing = targets
    .map((target) => binaryFileName(command, target))
    .filter((file) => !existsSync(path.join(binariesDir, file)));
  if (missing.length > 0) {
    throw new Error(
      `Missing ${command} binaries in ${binariesDir}: ${missing.join(', ')}. Build them with \`pnpm run build:bin\`.`
    );
  }

  return targets.map((target) => {
    const name = platformPackageName(command, target);
    const dir = path.join(outDir, `${command}-${targetName(target)}`);
    const binary = binaryFileName(command, target);
    mkdirSync(path.join(dir, 'bin'), { recursive: true });
    copyFileSync(path.join(binariesDir, binary), path.join(dir, 'bin', binary));
    chmodSync(path.join(dir, 'bin', binary), 0o755);
    copyFileSync(
      path.join(packageDir, 'LICENSE.md'),
      path.join(dir, 'LICENSE.md')
    );
    writeJson(path.join(dir, 'package.json'), {
      name,
      version: manifest.version,
      description: `The ${targetName(target)} binary for ${command}`,
      license: manifest.license,
      author: manifest.author,
      homepage: manifest.homepage,
      // npm provenance checks this against the repository that publishes.
      repository: manifest.repository,
      os: [target.os],
      cpu: [target.cpu],
      ...(target.libc && { libc: [target.libc] }),
      files: ['bin'],
      // Yarn PnP keeps packages zipped unless told to extract them; a zipped binary cannot run.
      preferUnplugged: true,
    });
    return { name, dir };
  });
}

/** Whether `name@version` is on npm; throws when npm gives no clear answer. */
export async function isPublished(run, name, version) {
  const spec = `${name}@${version}`;
  const result = await run('npm', ['view', spec, 'version', '--json']);
  let body;
  try {
    body = JSON.parse(result.stdout);
  } catch {
    body = undefined;
  }
  if (result.code === 0 && body === version) return true;
  if (result.code !== 0 && body?.error?.code === 'E404') return false;
  throw new Error(
    `Could not check whether ${spec} is on npm: ${(result.stderr || result.stdout).trim()}`
  );
}

async function publishIfMissing({
  run,
  sleep,
  attempts,
  retryDelayMs,
  name,
  version,
  cwd,
  command,
  args,
}) {
  const spec = `${name}@${version}`;
  if (await isPublished(run, name, version)) {
    log(`${spec} is already on npm`);
    return;
  }
  for (let attempt = 1; ; attempt++) {
    log(`Publishing ${spec}`);
    const { code } = await run(command, args, { cwd, inherit: true });
    if (code === 0) return;
    // The registry sometimes rejects the short-lived trusted publishing token
    // partway through a large upload, and a fresh npm run exchanges a new one.
    if (await isPublished(run, name, version).catch(() => false)) {
      log(`${spec} reached npm despite the error`);
      return;
    }
    if (attempt === attempts) {
      throw new Error(`Publishing ${spec} failed after ${attempts} attempts`);
    }
    log(
      `Publishing ${spec} failed (attempt ${attempt} of ${attempts}), retrying in ${retryDelayMs / 1000}s`
    );
    await sleep(retryDelayMs);
  }
}

/** Publishes the platform packages, then the root package, skipping versions already on npm; package.json is restored even on failure. */
export async function publishBinaryRelease({
  packageDir,
  run = runCommand,
  sleep = delay,
  attempts = 5,
  retryDelayMs = 30_000,
}) {
  const manifestPath = path.join(packageDir, 'package.json');
  const original = readFileSync(manifestPath, 'utf8');
  const manifest = prepareBinaryManifest(JSON.parse(original));
  const stageDir = mkdtempSync(
    path.join(tmpdir(), `${manifest.name}-binary-packages-`)
  );
  const retry = {
    run,
    sleep,
    attempts,
    retryDelayMs,
    version: manifest.version,
  };
  try {
    const platformPackages = stagePlatformPackages({
      packageDir,
      manifest,
      outDir: stageDir,
    });
    writeJson(manifestPath, manifest);
    for (const { name, dir } of platformPackages) {
      await publishIfMissing({
        ...retry,
        name,
        cwd: dir,
        command: 'npm',
        args: [
          'publish',
          '--tag',
          BINARY_DIST_TAG,
          '--access',
          'public',
          '--ignore-scripts',
        ],
      });
    }
    await publishIfMissing({
      ...retry,
      name: manifest.name,
      cwd: packageDir,
      command: 'pnpm',
      args: ['publish', '--tag', BINARY_DIST_TAG, '--no-git-checks'],
    });
  } finally {
    writeFileSync(manifestPath, original);
    rmSync(stageDir, { recursive: true, force: true });
  }
}

/** The packages of this version's `bin` release that are not on npm yet. */
export async function findUnpublishedPackages({
  packageDir,
  run = runCommand,
}) {
  const manifest = prepareBinaryManifest(
    readJson(path.join(packageDir, 'package.json'))
  );
  const unpublished = [];
  for (const name of [
    ...Object.keys(manifest.optionalDependencies),
    manifest.name,
  ]) {
    if (!(await isPublished(run, name, manifest.version))) {
      unpublished.push(`${name}@${manifest.version}`);
    }
  }
  return unpublished;
}

function runCommand(command, args, { cwd, inherit = false } = {}) {
  return new Promise((resolve, reject) => {
    const stdio = inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'];
    // On Windows npm and pnpm are .cmd shims, which only a shell can run; the
    // arguments are package names, versions and flags.
    const child =
      process.platform === 'win32'
        ? spawn([command, ...args].join(' '), { cwd, stdio, shell: true })
        : spawn(command, args, { cwd, stdio });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => (stdout += chunk));
    child.stderr?.on('data', (chunk) => (stderr += chunk));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

function log(message) {
  process.stdout.write(`${message}\n`);
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

async function main(argv) {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      target: { type: 'string', multiple: true },
    },
  });
  const packageDir = process.cwd();
  const manifestPath = path.join(packageDir, 'package.json');
  switch (positionals[0]) {
    case 'prepare':
      writeJson(manifestPath, prepareBinaryManifest(readJson(manifestPath)));
      return;
    case 'restore':
      writeJson(manifestPath, restoreManifest(readJson(manifestPath)));
      return;
    case 'stage':
      if (!values.out) throw new Error('stage needs --out <directory>');
      for (const { name, dir } of stagePlatformPackages({
        packageDir,
        manifest: readJson(manifestPath),
        outDir: path.resolve(values.out),
        targets: values.target?.map(findTarget),
      })) {
        log(`Staged ${name} in ${dir}`);
      }
      return;
    case 'publish':
      await publishBinaryRelease({ packageDir });
      return;
    case 'published': {
      const unpublished = await findUnpublishedPackages({ packageDir });
      for (const spec of unpublished) log(`${spec} is not on npm`);
      process.exitCode = unpublished.length > 0 ? 1 : 0;
      return;
    }
    default:
      throw new Error(
        'Usage: binary-packages.mjs <prepare|restore|stage --out <dir> [--target <os-cpu>]...|publish|published>'
      );
  }
}

if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
) {
  await main(process.argv.slice(2));
}
