import {
  constants,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';
import { javascriptPackagesPath } from '../../../javascript-packages.mjs';
import { capture, log, run } from './proc.mjs';

const CURRENT_CHECKOUT_REFS = new Set(['.', 'WORKTREE']);
const SWC_PLUGIN = 'next/swc-plugin';
const SWC_TARGET = join(SWC_PLUGIN, 'target');
const SWC_WASM = 'next/dist/gt_swc_plugin.wasm';

export async function resolveSource(repoRoot, ref) {
  if (CURRENT_CHECKOUT_REFS.has(ref)) {
    const sha = await capture('git', ['rev-parse', 'HEAD'], repoRoot);
    const dirty =
      (
        await capture(
          'git',
          ['status', '--porcelain', '--untracked-files=normal'],
          repoRoot
        )
      ).length > 0;
    return { ref, sha, dirty, currentCheckout: true, id: 'worktree' };
  }
  const sha = await capture(
    'git',
    ['rev-parse', '--verify', `${ref}^{commit}`],
    repoRoot
  );
  return {
    ref,
    sha,
    dirty: false,
    currentCheckout: false,
    id: sha.slice(0, 12),
  };
}

export async function resolveRefs(repoRoot, { base, head, exactBase }) {
  const refs = {
    base: await resolveSource(repoRoot, base),
    head: await resolveSource(repoRoot, head),
  };
  if (exactBase || refs.base.currentCheckout) return refs;
  const sha = await capture(
    'git',
    ['merge-base', refs.base.sha, refs.head.sha],
    repoRoot
  );
  if (sha === refs.base.sha) return refs;
  if (sha === refs.head.sha && !refs.head.dirty) {
    throw new Error(
      `--head ${head} is an ancestor of --base ${base}, so their merge base is the head itself; pass --exact-base to compare the two refs as given.`
    );
  }
  return {
    ...refs,
    base: {
      ...refs.base,
      ref: `merge base of ${base} and ${head}`,
      sha,
      id: sha.slice(0, 12),
    },
  };
}

async function ensureWorktree(repoRoot, dir, sha, logFile) {
  if (existsSync(dir)) {
    const current = await capture('git', ['rev-parse', 'HEAD'], dir).catch(
      () => ''
    );
    if (current === sha) return false;
    await run('git', ['worktree', 'remove', '--force', dir], {
      cwd: repoRoot,
      logFile,
    }).catch(() => rmSync(dir, { recursive: true, force: true }));
  }
  await run('git', ['worktree', 'prune'], { cwd: repoRoot, logFile });
  await run('git', ['worktree', 'add', '--detach', dir, sha], {
    cwd: repoRoot,
    logFile,
  });
  return true;
}

async function seedCargoTarget(dir, seedDirs, logFile) {
  const packagesDir = join(dir, javascriptPackagesPath(dir));
  const target = join(packagesDir, SWC_TARGET);
  if (existsSync(target)) return undefined;
  const seed = seedDirs
    .map((seedDir) =>
      join(seedDir, javascriptPackagesPath(seedDir), SWC_TARGET)
    )
    .find((candidate) => existsSync(candidate));
  if (!seed) return undefined;
  cpSync(seed, target, { recursive: true, mode: constants.COPYFILE_FICLONE });
  // Copied fingerprints track the seed's sources, so Cargo would reuse its plugin.
  await run(
    'cargo',
    [
      'clean',
      '--release',
      '--target',
      'wasm32-wasip1',
      '--package',
      'gt-swc-plugin',
    ],
    { cwd: join(packagesDir, SWC_PLUGIN), logFile }
  );
  return seed;
}

async function install(dir, logFile) {
  const args = [
    'install',
    '--frozen-lockfile',
    '--config.confirm-modules-purge=false',
  ];
  try {
    await run('pnpm', args, { cwd: dir, logFile });
  } catch {
    log('  pnpm install failed; retrying with --force');
    await run('pnpm', [...args, '--force'], { cwd: dir, logFile });
  }
}

function readWorkspacePackages(dir) {
  const packagesDir = join(dir, javascriptPackagesPath(dir));
  const packages = new Map();
  for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pkgPath = join(packagesDir, entry.name, 'package.json');
    if (!existsSync(pkgPath)) continue;
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
    packages.set(pkg.name, { dir: join(packagesDir, entry.name), pkg });
  }
  return packages;
}

export function workspaceClosure(dir, rootName) {
  const packages = readWorkspacePackages(dir);
  const closure = [];
  const queue = [rootName];
  const seen = new Set();
  while (queue.length > 0) {
    const name = queue.shift();
    if (seen.has(name)) continue;
    seen.add(name);
    const entry = packages.get(name);
    if (!entry)
      throw new Error(`Workspace package ${name} not found in ${dir}`);
    closure.push({ name, dir: entry.dir, version: entry.pkg.version });
    const deps = {
      ...entry.pkg.dependencies,
      ...entry.pkg.optionalDependencies,
    };
    for (const [dep, spec] of Object.entries(deps)) {
      if (String(spec).startsWith('workspace:')) queue.push(dep);
    }
  }
  return closure;
}

async function packClosure(dir, tarballDir, logFile) {
  const closure = workspaceClosure(dir, 'gt-next');
  rmSync(tarballDir, { recursive: true, force: true });
  mkdirSync(tarballDir, { recursive: true });
  const tarballs = {};
  for (const pkg of closure) {
    const { stdout } = await run(
      'pnpm',
      ['pack', '--pack-destination', tarballDir],
      { cwd: pkg.dir, logFile }
    );
    const file = basename(stdout.trim().split('\n').pop() ?? '');
    if (!file.endsWith('.tgz') || !existsSync(join(tarballDir, file))) {
      throw new Error(`Could not find the tarball pnpm packed for ${pkg.name}`);
    }
    tarballs[pkg.name] = join(tarballDir, file);
  }
  const packed = closure.map((pkg) => ({
    name: pkg.name,
    version: pkg.version,
    tarball: tarballs[pkg.name],
  }));
  return packed;
}

export async function prepareSource({
  repoRoot,
  workDir,
  source,
  skipBuildPackages,
  seedDirs,
  logDir,
}) {
  const logFile = join(logDir, `source-${source.id}.log`);
  const dir = source.currentCheckout
    ? repoRoot
    : join(workDir, 'src', source.id);
  const tarballDir = join(workDir, 'tarballs', source.id);
  const timings = {};
  let start = performance.now();

  if (!source.currentCheckout) {
    const created = await ensureWorktree(repoRoot, dir, source.sha, logFile);
    log(`  worktree ${created ? 'created' : 'reused'}: ${dir}`);
    const seed = await seedCargoTarget(dir, seedDirs, logFile);
    if (seed) log(`  seeded SWC plugin cargo target from ${seed}`);
    timings.worktreeMs = performance.now() - start;
    start = performance.now();
    await install(dir, logFile);
    timings.installMs = performance.now() - start;
  }

  start = performance.now();
  if (!skipBuildPackages) {
    await run(
      'pnpm',
      [
        'exec',
        'turbo',
        'run',
        'build',
        '--filter=gt-next...',
        '--filter=gt...',
        '--output-logs=errors-only',
      ],
      { cwd: dir, logFile }
    );
  }
  timings.buildPackagesMs = performance.now() - start;

  start = performance.now();
  const packed = await packClosure(dir, tarballDir, logFile);
  timings.packMs = performance.now() - start;
  log(
    `  packed ${packed.length} packages: ${packed.map((p) => p.name).join(', ')}`
  );

  const packagesPath = javascriptPackagesPath(dir);
  const cliPath = join(dir, packagesPath, 'cli/dist/main.js');
  if (!existsSync(cliPath)) {
    throw new Error(`gt CLI is not built at ${cliPath}`);
  }
  const wasmPath = join(dir, packagesPath, SWC_WASM);
  const swcPlugin = {
    sourceTree: source.dirty
      ? undefined
      : await capture(
          'git',
          ['rev-parse', `${source.sha}:${packagesPath}/${SWC_PLUGIN}`],
          repoRoot
        ),
    wasmSha256: existsSync(wasmPath)
      ? createHash('sha256').update(readFileSync(wasmPath)).digest('hex')
      : undefined,
  };
  return { ...source, dir, cliPath, packed, swcPlugin, timings, logFile };
}

export async function removeWorktree(repoRoot, dir) {
  await run('git', ['worktree', 'remove', '--force', dir], { cwd: repoRoot });
}
