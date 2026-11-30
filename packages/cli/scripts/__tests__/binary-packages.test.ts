import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NATIVE_TARGETS } from '../../src/bin/nativeBinary';
import {
  BINARY_TARGETS,
  binaryFileName,
  findUnpublishedPackages,
  prepareBinaryManifest,
  publishBinaryRelease,
  restoreManifest,
  stagePlatformPackages,
  targetName,
} from '../binary-packages.mjs';

const packagesDir = fileURLToPath(new URL('../../..', import.meta.url));
const PLATFORM_PACKAGES = [
  '@generaltranslation/gt-darwin-arm64',
  '@generaltranslation/gt-darwin-x64',
  '@generaltranslation/gt-linux-arm64',
  '@generaltranslation/gt-linux-x64',
  '@generaltranslation/gt-win32-x64',
];
const manifest = {
  name: 'gt',
  version: '2.28.5',
  bin: 'bin/main.js',
  files: ['bin', 'dist', 'CHANGELOG.md'],
  license: 'MIT',
  repository: {
    type: 'git',
    url: 'git+https://github.com/generaltranslation/gt.git',
  },
  dependencies: { commander: '^12.1.0' },
};

const tempDirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'gt-binary-packages-'));
  tempDirs.push(dir);
  return dir;
}

function createPackageDir({
  binaries = BINARY_TARGETS,
}: { binaries?: typeof BINARY_TARGETS } = {}) {
  const dir = tempDir();
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  writeFileSync(path.join(dir, 'package.json'), manifestText);
  writeFileSync(path.join(dir, 'LICENSE.md'), 'MIT License\n');
  mkdirSync(path.join(dir, 'binaries'));
  for (const target of binaries) {
    writeFileSync(
      path.join(dir, 'binaries', binaryFileName('gt', target)),
      `binary for ${targetName(target)}`
    );
  }
  return { dir, manifestText };
}

type Call = { command: string; args: string[]; cwd?: string };

// Answers `npm view` from `published` and adds each successful publish to it.
function createRegistry({
  published = [] as string[],
  publishFailures = {} as Record<string, number>,
  publishLandsDespiteFailure = false,
  viewOutput,
}: {
  published?: string[];
  publishFailures?: Record<string, number>;
  publishLandsDespiteFailure?: boolean;
  viewOutput?: { code: number; stdout: string; stderr: string };
} = {}) {
  const registry = new Set(published);
  const calls: Call[] = [];
  const manifestsAtPublish: Record<string, unknown>[] = [];
  const run = vi.fn(
    async (command: string, args: string[], { cwd }: { cwd?: string } = {}) => {
      calls.push({ command, args, cwd });
      if (args[0] === 'view') {
        if (viewOutput) return viewOutput;
        const spec = args[1];
        return registry.has(spec)
          ? {
              code: 0,
              stdout: JSON.stringify(spec.slice(spec.lastIndexOf('@') + 1)),
              stderr: '',
            }
          : {
              code: 1,
              stdout: JSON.stringify({ error: { code: 'E404' } }),
              stderr: '',
            };
      }
      const published = JSON.parse(
        readFileSync(path.join(cwd!, 'package.json'), 'utf8')
      );
      manifestsAtPublish.push(published);
      const spec = `${published.name}@${published.version}`;
      if (publishFailures[published.name]) {
        publishFailures[published.name]--;
        if (publishLandsDespiteFailure) registry.add(spec);
        return { code: 1, stdout: '', stderr: 'E401' };
      }
      registry.add(spec);
      return { code: 0, stdout: '', stderr: '' };
    }
  );
  const publishedSpecs = () =>
    manifestsAtPublish.map(({ name, version }) => `${name}@${version}`);
  return { registry, calls, run, manifestsAtPublish, publishedSpecs };
}

describe('prepareBinaryManifest', () => {
  it('pins every platform package to the bin version and runs the launcher', () => {
    expect(prepareBinaryManifest(manifest)).toEqual({
      ...manifest,
      version: '2.28.5-bin.0',
      bin: 'dist/bin/bin-main.js',
      optionalDependencies: Object.fromEntries(
        PLATFORM_PACKAGES.map((name) => [name, '2.28.5-bin.0'])
      ),
    });
  });

  it('does not add a second bin suffix to a prepared manifest', () => {
    const prepared = prepareBinaryManifest(manifest);
    expect(prepareBinaryManifest(prepared)).toEqual(prepared);
  });
});

describe('restoreManifest', () => {
  it.each([
    ['a prepared manifest', prepareBinaryManifest(manifest)],
    ['an unprepared manifest', manifest],
  ])('returns the original from %s', (_, input) => {
    expect(JSON.stringify(restoreManifest(input))).toBe(
      JSON.stringify(manifest)
    );
  });

  it('keeps optional dependencies of its own', () => {
    const withOptional = {
      ...manifest,
      optionalDependencies: { fsevents: '^2.3.3' },
    };
    expect(restoreManifest(prepareBinaryManifest(withOptional))).toEqual(
      withOptional
    );
  });
});

describe.each(['cli', 'gtx-cli'])('packages/%s/package.json', (dir) => {
  const source = readFileSync(
    path.join(packagesDir, dir, 'package.json'),
    'utf8'
  );

  // Changesets publishes this manifest as it is, so it is what `npm i gt` installs.
  it('publishes only the JavaScript CLI under the default tag', () => {
    const { bin, files, optionalDependencies } = JSON.parse(source);

    expect({
      bin,
      shipsBinaries: files.includes('binaries'),
      optionalDependencies,
    }).toEqual({
      bin: 'bin/main.js',
      shipsBinaries: false,
      optionalDependencies: undefined,
    });
  });

  it('is left unchanged by bin:restore', () => {
    expect(
      `${JSON.stringify(restoreManifest(JSON.parse(source)), null, 2)}\n`
    ).toBe(source);
  });
});

it('lists the targets the launcher looks for', () => {
  expect(BINARY_TARGETS.map(targetName)).toEqual(NATIVE_TARGETS);
});

describe('stagePlatformPackages', () => {
  it('writes a package for each target that holds its binary', () => {
    const { dir } = createPackageDir();
    const outDir = tempDir();
    const prepared = prepareBinaryManifest(manifest);

    const staged = stagePlatformPackages({
      packageDir: dir,
      manifest: prepared,
      outDir,
    });

    expect(staged.map(({ name }: { name: string }) => name)).toEqual(
      PLATFORM_PACKAGES
    );
    const linux = path.join(outDir, 'gt-linux-x64');
    expect(
      JSON.parse(readFileSync(path.join(linux, 'package.json'), 'utf8'))
    ).toEqual({
      name: '@generaltranslation/gt-linux-x64',
      version: '2.28.5-bin.0',
      description: 'The linux-x64 binary for gt',
      license: 'MIT',
      repository: manifest.repository,
      os: ['linux'],
      cpu: ['x64'],
      libc: ['glibc'],
      files: ['bin'],
      preferUnplugged: true,
    });
    expect(readFileSync(path.join(linux, 'bin', 'gt-linux-x64'), 'utf8')).toBe(
      'binary for linux-x64'
    );
    expect(readdirSync(path.join(outDir, 'gt-win32-x64', 'bin'))).toEqual([
      'gt-win32-x64.exe',
    ]);
    expect(
      JSON.parse(
        readFileSync(
          path.join(outDir, 'gt-darwin-arm64', 'package.json'),
          'utf8'
        )
      )
    ).not.toHaveProperty('libc');
    expect(existsSync(path.join(linux, 'LICENSE.md'))).toBe(true);
    if (process.platform !== 'win32') {
      expect(
        statSync(path.join(linux, 'bin', 'gt-linux-x64')).mode & 0o777
      ).toBe(0o755);
    }
  });

  it('writes nothing when a binary is missing', () => {
    const { dir } = createPackageDir({
      binaries: BINARY_TARGETS.filter((target) => target.os !== 'win32'),
    });
    const outDir = tempDir();

    expect(() =>
      stagePlatformPackages({ packageDir: dir, manifest, outDir })
    ).toThrow('gt-win32-x64.exe');
    expect(readdirSync(outDir)).toEqual([]);
  });
});

describe('publishBinaryRelease', () => {
  const options = { sleep: async () => {}, retryDelayMs: 0 };

  it('publishes the platform packages before the package that depends on them', async () => {
    const { dir, manifestText } = createPackageDir();
    const { run, calls, manifestsAtPublish, publishedSpecs } = createRegistry();

    await publishBinaryRelease({ packageDir: dir, run, ...options });

    expect(publishedSpecs()).toEqual([
      ...PLATFORM_PACKAGES.map((name) => `${name}@2.28.5-bin.0`),
      'gt@2.28.5-bin.0',
    ]);
    const publishes = calls.filter((call) => call.args[0] === 'publish');
    expect(
      publishes.slice(0, -1).map(({ command, args }) => [command, args])
    ).toEqual(
      PLATFORM_PACKAGES.map(() => [
        'npm',
        ['publish', '--tag', 'bin', '--access', 'public', '--ignore-scripts'],
      ])
    );
    expect(publishes.at(-1)).toEqual({
      command: 'pnpm',
      args: ['publish', '--tag', 'bin', '--no-git-checks'],
      cwd: dir,
    });
    expect(manifestsAtPublish.at(-1)).toEqual(prepareBinaryManifest(manifest));
    expect(readFileSync(path.join(dir, 'package.json'), 'utf8')).toBe(
      manifestText
    );
  });

  it('skips versions a previous run published', async () => {
    const { dir } = createPackageDir();
    const { run, publishedSpecs } = createRegistry({
      published: [
        '@generaltranslation/gt-darwin-arm64@2.28.5-bin.0',
        '@generaltranslation/gt-darwin-x64@2.28.5-bin.0',
      ],
    });

    await publishBinaryRelease({ packageDir: dir, run, ...options });

    expect(publishedSpecs()).toEqual([
      '@generaltranslation/gt-linux-arm64@2.28.5-bin.0',
      '@generaltranslation/gt-linux-x64@2.28.5-bin.0',
      '@generaltranslation/gt-win32-x64@2.28.5-bin.0',
      'gt@2.28.5-bin.0',
    ]);
  });

  it.each([
    ['retries a failed publish', false, 2],
    ['accepts a publish that reached npm despite an error', true, 1],
  ])('%s', async (_, publishLandsDespiteFailure, attempts) => {
    const { dir } = createPackageDir();
    const { run, registry, publishedSpecs } = createRegistry({
      publishFailures: { '@generaltranslation/gt-linux-x64': 1 },
      publishLandsDespiteFailure,
    });

    await publishBinaryRelease({ packageDir: dir, run, ...options });

    expect(
      publishedSpecs().filter(
        (spec) => spec === '@generaltranslation/gt-linux-x64@2.28.5-bin.0'
      )
    ).toHaveLength(attempts);
    expect(registry.has('gt@2.28.5-bin.0')).toBe(true);
  });

  it('does not publish the root package when a platform package fails', async () => {
    const { dir, manifestText } = createPackageDir();
    const { run, registry } = createRegistry({
      publishFailures: { '@generaltranslation/gt-linux-x64': 5 },
    });

    await expect(
      publishBinaryRelease({ packageDir: dir, run, ...options })
    ).rejects.toThrow(
      'Publishing @generaltranslation/gt-linux-x64@2.28.5-bin.0 failed after 5 attempts'
    );
    expect(registry.has('gt@2.28.5-bin.0')).toBe(false);
    expect(readFileSync(path.join(dir, 'package.json'), 'utf8')).toBe(
      manifestText
    );
  });

  it.each([
    [
      'npm cannot be reached',
      { code: 1, stdout: '', stderr: 'npm error code ETIMEDOUT' },
    ],
    [
      'npm reports another version',
      { code: 0, stdout: '"2.28.4-bin.0"', stderr: '' },
    ],
  ])('publishes nothing when %s', async (_, viewOutput) => {
    const { dir } = createPackageDir();
    const { run, calls } = createRegistry({ viewOutput });

    await expect(
      publishBinaryRelease({ packageDir: dir, run, ...options })
    ).rejects.toThrow(
      'Could not check whether @generaltranslation/gt-darwin-arm64@2.28.5-bin.0 is on npm'
    );
    expect(calls.filter((call) => call.args[0] === 'publish')).toEqual([]);
  });

  it('runs no npm command when a binary is missing', async () => {
    const { dir, manifestText } = createPackageDir({ binaries: [] });
    const { run } = createRegistry();

    await expect(
      publishBinaryRelease({ packageDir: dir, run, ...options })
    ).rejects.toThrow('Missing gt binaries');
    expect(run).not.toHaveBeenCalled();
    expect(readFileSync(path.join(dir, 'package.json'), 'utf8')).toBe(
      manifestText
    );
  });
});

describe('findUnpublishedPackages', () => {
  const allSpecs = [...PLATFORM_PACKAGES, 'gt'].map(
    (name) => `${name}@2.28.5-bin.0`
  );

  it.each([
    ['nothing when every package is on npm', allSpecs, []],
    [
      'a missing platform package',
      allSpecs.filter((spec) => !spec.includes('win32')),
      ['@generaltranslation/gt-win32-x64@2.28.5-bin.0'],
    ],
    [
      'a missing root package',
      allSpecs.filter((spec) => !spec.startsWith('gt@')),
      ['gt@2.28.5-bin.0'],
    ],
  ])('lists %s', async (_, published, expected) => {
    const { dir } = createPackageDir();
    const { run } = createRegistry({ published });

    expect(await findUnpublishedPackages({ packageDir: dir, run })).toEqual(
      expected
    );
  });
});
