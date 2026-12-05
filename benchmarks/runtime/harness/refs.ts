import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { log, run, section } from './exec.ts';
import type { RefName } from './types.ts';

/** Packages whose workspace dependency closure the benchmark app installs from tarballs. */
const rootPackages = ['gt-next', 'gt-i18n', '@generaltranslation/compiler'];

export type PreparedRef = {
  name: RefName;
  sha: string;
  label: string;
  /** The packages and lockfile, committed and uncommitted, that the tarballs and CLI were built from. */
  fingerprint: string;
  root: string;
  tarballs: Record<string, string>;
};

export function resolveMergeBase(repoRoot: string, baseRef: string): string {
  return run('git', ['merge-base', baseRef, 'HEAD'], {
    cwd: repoRoot,
    quiet: true,
  }).trim();
}

export function describeRef(root: string): string {
  const sha = run('git', ['rev-parse', '--short', 'HEAD'], {
    cwd: root,
    quiet: true,
  }).trim();
  const dirty = run('git', ['status', '--porcelain', '--untracked-files=no'], {
    cwd: root,
    quiet: true,
  }).trim();
  return dirty ? `${sha}+dirty` : sha;
}

export function fingerprintRef(root: string): string {
  const inputs = ['packages', 'pnpm-lock.yaml'];
  const trees = run(
    'git',
    ['rev-parse', ...inputs.map((input) => `HEAD:${input}`)],
    { cwd: root, quiet: true }
  );
  const diff = run('git', ['diff', 'HEAD', '--binary', '--', ...inputs], {
    cwd: root,
    quiet: true,
  });
  return createHash('sha256').update(trees).update(diff).digest('hex');
}

export function checkoutBase(
  repoRoot: string,
  sha: string,
  directory: string
): void {
  if (existsSync(directory)) {
    const current = run('git', ['rev-parse', 'HEAD'], {
      cwd: directory,
      quiet: true,
    }).trim();
    if (current === sha) {
      log(`Reusing base worktree at ${directory}`);
      return;
    }
    run('git', ['worktree', 'remove', '--force', directory], {
      cwd: repoRoot,
    });
  }
  run('git', ['worktree', 'add', '--detach', directory, sha], {
    cwd: repoRoot,
  });
}

export function removeBaseCheckout(repoRoot: string, directory: string): void {
  if (!existsSync(directory)) return;
  run('git', ['worktree', 'remove', '--force', directory], { cwd: repoRoot });
}

function buildEnv(turboCacheDir: string): NodeJS.ProcessEnv {
  // tsdown runs publint and attw on every cache miss in CI, which only slows this build.
  return {
    CI: undefined,
    TURBO_CACHE_DIR: turboCacheDir,
    TURBO_TELEMETRY_DISABLED: '1',
  };
}

/** Builds the packages the benchmark app installs, and the CLI that generates its translations; gt-next skips its SWC plugin. */
export function buildRef(
  root: string,
  turboCacheDir: string,
  install: boolean
): void {
  if (install) {
    run('pnpm', ['install', '--frozen-lockfile'], { cwd: root });
  }
  const env = buildEnv(turboCacheDir);
  run(
    'pnpm',
    [
      'exec',
      'turbo',
      'run',
      'build',
      '--filter=gt-next^...',
      '--filter=gt-i18n...',
      '--filter=gt...',
      '--output-logs=errors-only',
    ],
    { cwd: root, env }
  );
  run('pnpm', ['--filter', 'gt-next', 'run', 'transpile'], {
    cwd: root,
    env,
    quiet: true,
  });
}

function readWorkspacePackages(root: string): Map<string, string> {
  const packages = new Map<string, string>();
  for (const entry of readdirSync(join(root, 'packages'))) {
    const manifestPath = join(root, 'packages', entry, 'package.json');
    if (!existsSync(manifestPath)) continue;
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      name: string;
    };
    packages.set(manifest.name, join(root, 'packages', entry));
  }
  return packages;
}

function workspaceClosure(packages: Map<string, string>): string[] {
  const seen = new Set<string>();
  const queue = [...rootPackages];
  while (queue.length > 0) {
    const name = queue.shift()!;
    if (seen.has(name)) continue;
    const directory = packages.get(name);
    if (!directory) throw new Error(`Workspace package ${name} not found`);
    seen.add(name);
    const manifest = JSON.parse(
      readFileSync(join(directory, 'package.json'), 'utf8')
    ) as { dependencies?: Record<string, string> };
    for (const [dependency, range] of Object.entries(
      manifest.dependencies ?? {}
    )) {
      if (range.startsWith('workspace:')) queue.push(dependency);
    }
  }
  return [...seen].sort();
}

export function packRef(
  root: string,
  destination: string
): Record<string, string> {
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(destination, { recursive: true });
  const packages = readWorkspacePackages(root);
  const tarballs: Record<string, string> = {};
  for (const name of workspaceClosure(packages)) {
    const output = run('pnpm', ['pack', '--pack-destination', destination], {
      cwd: packages.get(name)!,
      quiet: true,
    });
    const tarball = basename(output.trim().split('\n').pop()!.trim());
    tarballs[name] = join(destination, tarball);
  }
  log(`Packed ${Object.keys(tarballs).join(', ')}`);
  return tarballs;
}

export function prepareRef(options: {
  name: RefName;
  root: string;
  workDir: string;
  turboCacheDir: string;
  install: boolean;
}): PreparedRef {
  const sha = run('git', ['rev-parse', 'HEAD'], {
    cwd: options.root,
    quiet: true,
  }).trim();
  const label = describeRef(options.root);
  section(`Building ${options.name} (${label})`);
  buildRef(options.root, options.turboCacheDir, options.install);
  const tarballs = packRef(
    options.root,
    join(options.workDir, options.name, 'tarballs')
  );
  return {
    name: options.name,
    sha,
    label,
    fingerprint: fingerprintRef(options.root),
    root: options.root,
    tarballs,
  };
}
