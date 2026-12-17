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

const EXACT_SEMVER_RE =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export function isExactVersion(spec) {
  return typeof spec === 'string' && EXACT_SEMVER_RE.test(spec.trim());
}

function defaultResolveVersion(pkg, spec) {
  const out = execFileSync('npm', ['view', `${pkg}@${spec}`, 'version'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  // npm view can print multiple lines if a range matches several versions; pick the last (highest) line.
  const lines = out
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const last = lines[lines.length - 1] || '';
  const match = last.match(/(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/);
  if (!match) {
    throw new Error(
      `Failed to resolve concrete npm version for ${pkg}@${spec} (got "${out}")`
    );
  }
  return match[1];
}

export function resolveConcreteSpecs(
  specs,
  resolveVersion = defaultResolveVersion
) {
  const resolved = {};
  for (const [pkg, spec] of Object.entries(specs)) {
    resolved[pkg] = isExactVersion(spec)
      ? spec.trim()
      : resolveVersion(pkg, spec);
  }
  return resolved;
}

function readInstalledVersion(root, pkg) {
  try {
    const pkgPath = path.join(root, 'node_modules', pkg, 'package.json');
    return JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version;
  } catch {
    return null;
  }
}

function installedExactSpecsMatch(dir, spec) {
  for (const [pkg, ver] of Object.entries(spec)) {
    if (isExactVersion(ver) && readInstalledVersion(dir, pkg) !== ver) {
      return false;
    }
  }
  return true;
}

export function npmInstall(dir, spec, runInstall) {
  fs.mkdirSync(dir, { recursive: true });
  const markerPath = path.join(dir, '.bench-install.json');
  const expected = JSON.stringify(spec);
  if (
    fs.existsSync(markerPath) &&
    fs.existsSync(path.join(dir, 'node_modules')) &&
    fs.readFileSync(markerPath, 'utf8') === expected &&
    installedExactSpecsMatch(dir, spec)
  ) {
    return false;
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
  // Drop stale lockfile so a moved dist-tag resolves cleanly to the new concrete version.
  fs.rmSync(path.join(dir, 'package-lock.json'), { force: true });
  if (runInstall) {
    runInstall(dir, spec);
  } else {
    execFileSync(
      'npm',
      ['install', '--no-audit', '--no-fund', '--loglevel=error'],
      { cwd: dir, stdio: 'inherit' }
    );
  }
  fs.writeFileSync(markerPath, expected);
  return true;
}

export function resolveSideSpecs({
  stableVersion,
  stableCompilerVersion,
  stableCliVersion,
  v12Version,
  v12CompilerVersion,
  v12CliVersion,
} = {}) {
  const stable = {
    'gt-react': stableVersion || DEFAULT_STABLE['gt-react'],
    'gt-next': stableVersion || DEFAULT_STABLE['gt-next'],
    '@generaltranslation/compiler':
      stableCompilerVersion || DEFAULT_STABLE['@generaltranslation/compiler'],
    gt: stableCliVersion || DEFAULT_STABLE.gt,
  };
  const v12 = {
    'gt-react': v12Version || DEFAULT_V12['gt-react'],
    'gt-next': v12Version || DEFAULT_V12['gt-next'],
    '@generaltranslation/compiler':
      v12CompilerVersion ||
      v12Version ||
      DEFAULT_V12['@generaltranslation/compiler'],
    gt: v12CliVersion || v12Version || DEFAULT_V12.gt,
  };
  return { stable, v12 };
}

export function ensureInstalls(
  workDir,
  {
    stableVersion,
    stableCompilerVersion,
    stableCliVersion,
    v12Version,
    v12CompilerVersion,
    v12CliVersion,
    needBrowser,
    resolveVersion = defaultResolveVersion,
    runInstall,
  }
) {
  const pkgsDir = path.join(workDir, 'pkgs');
  const rawSpecs = resolveSideSpecs({
    stableVersion,
    stableCompilerVersion,
    stableCliVersion,
    v12Version,
    v12CompilerVersion,
    v12CliVersion,
  });
  const stable = resolveConcreteSpecs(rawSpecs.stable, resolveVersion);
  const v12 = resolveConcreteSpecs(rawSpecs.v12, resolveVersion);

  const stableDir = path.join(pkgsDir, 'stable');
  const v12Dir = path.join(pkgsDir, 'v12');
  npmInstall(stableDir, { ...SHARED_RUNTIME_DEPS, ...stable }, runInstall);
  npmInstall(v12Dir, { ...SHARED_RUNTIME_DEPS, ...v12 }, runInstall);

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
