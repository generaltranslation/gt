import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const DEFAULT_STABLE = {
  'gt-react': 'latest',
  'gt-next': 'latest',
  '@generaltranslation/compiler': 'latest',
  gt: 'latest',
};

const DEFAULT_V12 = {
  'gt-react': 'samsara',
  'gt-next': 'samsara',
  '@generaltranslation/compiler': 'samsara',
  gt: 'samsara',
};

const SHARED_RUNTIME_DEPS = {
  react: '19.2.4',
  'react-dom': '19.2.4',
  next: '16.2.9',
  vite: '^8.4.0',
  '@vitejs/plugin-react': '^6.3.0',
  esbuild: '^0.28.0',
};

function readInstalledVersion(root, pkg) {
  try {
    const pkgPath = path.join(root, 'node_modules', pkg, 'package.json');
    return JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version;
  } catch {
    return null;
  }
}

function npmInstall(dir, spec) {
  fs.mkdirSync(dir, { recursive: true });
  const markerPath = path.join(dir, '.bench-install.json');
  const expected = JSON.stringify(spec);
  if (
    fs.existsSync(markerPath) &&
    fs.existsSync(path.join(dir, 'node_modules')) &&
    fs.readFileSync(markerPath, 'utf8') === expected
  ) {
    return;
  }
  const pkgJson = {
    name: `gt-v12-bench-${path.basename(dir)}`,
    private: true,
    type: 'module',
    dependencies: spec,
  };
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify(pkgJson, null, 2) + '\n'
  );
  execFileSync(
    'npm',
    ['install', '--no-audit', '--no-fund', '--loglevel=error'],
    { cwd: dir, stdio: 'inherit' }
  );
  fs.writeFileSync(markerPath, expected);
}

export function resolveSideSpecs({ stableVersion, v12Version }) {
  const stable = stableVersion
    ? {
        'gt-react': stableVersion,
        'gt-next': stableVersion,
        '@generaltranslation/compiler': 'latest',
        gt: 'latest',
      }
    : { ...DEFAULT_STABLE };
  const v12 = v12Version
    ? {
        'gt-react': v12Version,
        'gt-next': v12Version,
        '@generaltranslation/compiler': v12Version,
        gt: v12Version,
      }
    : { ...DEFAULT_V12 };
  return { stable, v12 };
}

export function ensureInstalls(
  workDir,
  { stableVersion, v12Version, needBrowser }
) {
  const pkgsDir = path.join(workDir, 'pkgs');
  const { stable, v12 } = resolveSideSpecs({ stableVersion, v12Version });

  const stableDir = path.join(pkgsDir, 'stable');
  const v12Dir = path.join(pkgsDir, 'v12');
  npmInstall(stableDir, { ...SHARED_RUNTIME_DEPS, ...stable });
  npmInstall(v12Dir, { ...SHARED_RUNTIME_DEPS, ...v12 });

  let playwrightDir = null;
  if (needBrowser) {
    playwrightDir = path.join(pkgsDir, 'playwright');
    npmInstall(playwrightDir, { playwright: '^1.59.0' });
    const pwBin = path.join(
      playwrightDir,
      'node_modules',
      '.bin',
      'playwright'
    );
    execFileSync(pwBin, ['install', 'chromium-headless-shell'], {
      cwd: playwrightDir,
      stdio: 'inherit',
    });
  }

  const readVersions = (dir) => ({
    'gt-react': readInstalledVersion(dir, 'gt-react'),
    'gt-next': readInstalledVersion(dir, 'gt-next'),
    '@generaltranslation/react-core': readInstalledVersion(
      dir,
      '@generaltranslation/react-core'
    ),
    'gt-i18n': readInstalledVersion(dir, 'gt-i18n'),
    generaltranslation: readInstalledVersion(dir, 'generaltranslation'),
    '@generaltranslation/compiler': readInstalledVersion(
      dir,
      '@generaltranslation/compiler'
    ),
    gt: readInstalledVersion(dir, 'gt'),
  });

  return {
    stableDir,
    v12Dir,
    playwrightDir,
    versions: {
      stable: readVersions(stableDir),
      v12: readVersions(v12Dir),
      shared: {
        react: readInstalledVersion(v12Dir, 'react'),
        next: readInstalledVersion(v12Dir, 'next'),
        vite: readInstalledVersion(v12Dir, 'vite'),
        esbuild: readInstalledVersion(v12Dir, 'esbuild'),
        node: process.version,
      },
    },
  };
}
