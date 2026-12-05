import {
  copyFileSync,
  cpSync,
  existsSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { run } from './proc.mjs';

export function readManifest(appDir) {
  return JSON.parse(readFileSync(join(appDir, 'bench-manifest.json'), 'utf8'));
}

export function copyTemplate(templateDir, appDir) {
  rmSync(appDir, { recursive: true, force: true });
  cpSync(templateDir, appDir, { recursive: true });
}

export function pinPackedClosure(appDir, packed) {
  const pkgPath = join(appDir, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const specs = Object.fromEntries(
    packed.map((entry) => [entry.name, `file:${entry.tarball}`])
  );
  pkg.dependencies = { ...pkg.dependencies, 'gt-next': specs['gt-next'] };
  pkg.pnpm = {
    ...pkg.pnpm,
    overrides: { ...pkg.pnpm?.overrides, ...specs },
  };
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
}

export function setGTConfigOptions(appDir, options) {
  const configPath = join(appDir, 'next.config.ts');
  const source = readFileSync(configPath, 'utf8');
  const call = 'withGTConfig(nextConfig)';
  if (!source.includes(call)) {
    throw new Error(`${configPath} does not call ${call}.`);
  }
  writeFileSync(
    configPath,
    source.replace(
      call,
      () => `withGTConfig(nextConfig, ${JSON.stringify(options, null, 2)})`
    )
  );
}

export async function installApp(appDir, { lockfileFrom, logFile }) {
  const lockfile = join(appDir, 'pnpm-lock.yaml');
  if (lockfileFrom && existsSync(lockfileFrom) && !existsSync(lockfile)) {
    copyFileSync(lockfileFrom, lockfile);
  }
  await run(
    'pnpm',
    [
      'install',
      '--ignore-workspace',
      '--config.enable-global-virtual-store=false',
      '--config.confirm-modules-purge=false',
      '--no-frozen-lockfile',
    ],
    { cwd: appDir, logFile }
  );
  return lockfile;
}

export function nextBin(appDir) {
  return join(appDir, 'node_modules', 'next', 'dist', 'bin', 'next');
}

export function installedVersion(appDir, name) {
  const pkgPath = join(appDir, 'node_modules', name, 'package.json');
  return existsSync(pkgPath)
    ? JSON.parse(readFileSync(pkgPath, 'utf8')).version
    : undefined;
}
