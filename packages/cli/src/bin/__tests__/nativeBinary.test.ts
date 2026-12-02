import { EventEmitter } from 'node:events';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  binaryFileName,
  findTarget,
  prepareBinaryManifest,
  stagePlatformPackages,
} from '../../../scripts/binary-packages.mjs';
import {
  findNativeBinary,
  isMuslLinux,
  launchCli,
  runNativeBinary,
  type Host,
} from '../nativeBinary';

const spawnMock = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({ spawn: spawnMock }));

type FakeChild = EventEmitter;

const tempDirs: string[] = [];
let child: FakeChild;

beforeEach(() => {
  child = new EventEmitter();
  spawnMock.mockReturnValue(child);
});

afterEach(() => {
  vi.restoreAllMocks();
  spawnMock.mockReset();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'gt-native-binary-'));
  tempDirs.push(dir);
  return dir;
}

// The launcher of an installed gt@2.28.5-bin.0, unless `manifest` says otherwise.
function writeLauncher(
  packageDir: string,
  manifest: object = prepareBinaryManifest({ name: 'gt', version: '2.28.5' })
): string {
  const launcher = path.join(packageDir, 'dist', 'bin', 'bin-main.js');
  mkdirSync(path.dirname(launcher), { recursive: true });
  writeFileSync(launcher, '');
  writeFileSync(
    path.join(packageDir, 'package.json'),
    JSON.stringify(manifest)
  );
  return pathToFileURL(launcher).href;
}

// Stages the platform package the release script would publish into `nodeModulesDir`.
function installPlatformPackage(
  nodeModulesDir: string,
  target: string,
  version = '2.28.5-bin.0'
): string {
  const source = tempDir();
  writeFileSync(path.join(source, 'LICENSE.md'), '');
  mkdirSync(path.join(source, 'binaries'));
  const binary = binaryFileName('gt', findTarget(target));
  writeFileSync(path.join(source, 'binaries', binary), version);
  stagePlatformPackages({
    packageDir: source,
    manifest: { name: 'gt', version },
    outDir: path.join(nodeModulesDir, '@generaltranslation'),
    targets: [findTarget(target)],
  });
  return path.join(
    nodeModulesDir,
    '@generaltranslation',
    `gt-${target}`,
    'bin',
    binary
  );
}

describe('findNativeBinary', () => {
  it.each([
    [
      'hoisted beside gt (npm)',
      (root: string) => {
        const launcherUrl = writeLauncher(
          path.join(root, 'node_modules', 'gt')
        );
        installPlatformPackage(path.join(root, 'node_modules'), 'linux-x64');
        return { launcherUrl, nodeModules: path.join(root, 'node_modules') };
      },
    ],
    [
      'nested under gt, while another version is hoisted (npm)',
      (root: string) => {
        const gtDir = path.join(root, 'node_modules', 'gt');
        const launcherUrl = writeLauncher(gtDir);
        installPlatformPackage(
          path.join(root, 'node_modules'),
          'linux-x64',
          '2.0.0-bin.0'
        );
        installPlatformPackage(path.join(gtDir, 'node_modules'), 'linux-x64');
        return { launcherUrl, nodeModules: path.join(gtDir, 'node_modules') };
      },
    ],
    [
      'staged beside a development build',
      (root: string) => {
        const launcherUrl = writeLauncher(
          path.join(root, 'node_modules', 'gt'),
          { name: 'gt', version: '2.28.5' }
        );
        installPlatformPackage(
          path.join(root, 'node_modules'),
          'linux-x64',
          '2.28.5'
        );
        return { launcherUrl, nodeModules: path.join(root, 'node_modules') };
      },
    ],
    [
      'beside gt in the virtual store (pnpm)',
      (root: string) => {
        const store = path.join(
          root,
          'node_modules',
          '.pnpm',
          'gt@2.28.5-bin.0',
          'node_modules'
        );
        const launcherUrl = writeLauncher(path.join(store, 'gt'));
        installPlatformPackage(store, 'linux-x64');
        return { launcherUrl, nodeModules: store };
      },
    ],
  ])('resolves the binary from the platform package %s', (_, install) => {
    const { launcherUrl, nodeModules } = install(tempDir());

    expect(findNativeBinary('gt', 'linux-x64', launcherUrl)).toBe(
      path.join(
        nodeModules,
        '@generaltranslation',
        'gt-linux-x64',
        'bin',
        'gt-linux-x64'
      )
    );
  });

  it('falls back to the binaries of a local build', () => {
    const packageDir = tempDir();
    const launcherUrl = writeLauncher(packageDir);
    mkdirSync(path.join(packageDir, 'binaries'));
    writeFileSync(path.join(packageDir, 'binaries', 'gt-win32-x64.exe'), '');

    expect(findNativeBinary('gt', 'win32-x64', launcherUrl)).toBe(
      path.join(packageDir, 'binaries', 'gt-win32-x64.exe')
    );
  });

  it('finds nothing when no platform package is installed', () => {
    expect(
      findNativeBinary('gt', 'linux-x64', writeLauncher(tempDir()))
    ).toBeUndefined();
  });

  it('skips the platform package of another release hoisted where this one resolves', () => {
    const root = tempDir();
    const launcherUrl = writeLauncher(path.join(root, 'node_modules', 'gt'));
    installPlatformPackage(
      path.join(root, 'node_modules'),
      'linux-x64',
      '2.0.0-bin.0'
    );

    expect(findNativeBinary('gt', 'linux-x64', launcherUrl)).toBeUndefined();
  });
});

describe('launchCli', () => {
  const linux: Host = { platform: 'linux', arch: 'x64', isMusl: () => false };

  it('runs the installed binary with the arguments and returns its exit code', async () => {
    const root = tempDir();
    const launcherUrl = writeLauncher(path.join(root, 'node_modules', 'gt'));
    const binary = installPlatformPackage(
      path.join(root, 'node_modules'),
      'linux-x64'
    );
    const runJsCli = vi.fn();

    const exitCode = launchCli({
      command: 'gt',
      launcherUrl,
      runJsCli,
      args: ['translate', '--dry-run'],
      host: linux,
    });
    child.emit('spawn');
    child.emit('close', 3);

    expect(await exitCode).toBe(3);
    expect(spawnMock).toHaveBeenCalledWith(binary, ['translate', '--dry-run'], {
      stdio: 'inherit',
    });
    expect(runJsCli).not.toHaveBeenCalled();
  });

  it.each([
    [
      'its platform package is not installed',
      linux,
      'gt Warning: The gt binary for linux-x64 is not installed. Running the JavaScript CLI instead. Reinstall gt@bin with optional dependencies enabled to use the binary.',
    ],
    [
      'the platform has no binary',
      { platform: 'win32', arch: 'arm64', isMusl: () => false } as Host,
      'gt Warning: gt has no binary for win32-arm64. Running the JavaScript CLI instead. Install gt@latest to run the JavaScript CLI without this warning.',
    ],
    [
      'Linux uses musl',
      { ...linux, isMusl: () => true },
      'gt Warning: gt has no binary for linux-x64-musl. Running the JavaScript CLI instead. Install gt@latest to run the JavaScript CLI without this warning.',
    ],
  ])('runs the JavaScript CLI when %s', async (_, host, warning) => {
    const root = tempDir();
    const launcherUrl = writeLauncher(path.join(root, 'node_modules', 'gt'));
    if (host.isMusl()) {
      installPlatformPackage(path.join(root, 'node_modules'), 'linux-x64');
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const runJsCli = vi.fn(async () => {});

    expect(
      await launchCli({ command: 'gt', launcherUrl, runJsCli, host })
    ).toBeUndefined();
    expect(runJsCli).toHaveBeenCalledOnce();
    expect(warn.mock.calls).toEqual([[warning]]);
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it('runs the JavaScript CLI once when the binary cannot start', async () => {
    const root = tempDir();
    const launcherUrl = writeLauncher(path.join(root, 'node_modules', 'gt'));
    const binary = installPlatformPackage(
      path.join(root, 'node_modules'),
      'linux-x64'
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const runJsCli = vi.fn(async () => {});

    const exitCode = launchCli({
      command: 'gt',
      launcherUrl,
      runJsCli,
      host: linux,
    });
    child.emit('error', new Error('spawn EACCES'));
    child.emit('close', -13);

    expect(await exitCode).toBeUndefined();
    expect(runJsCli).toHaveBeenCalledOnce();
    expect(warn.mock.calls).toEqual([
      [
        `gt Warning: Could not start the gt binary at ${binary}. Running the JavaScript CLI instead. Details: Error: spawn EACCES.`,
      ],
    ]);
  });
});

describe('runNativeBinary', () => {
  it.each([
    ['exits', [['close', 0]], 0],
    ['is killed by a signal', [['close', null]], 1],
    [
      'exits after a later error',
      [
        ['error', new Error('kill EPERM')],
        ['close', 2],
      ],
      2,
    ],
  ])(
    'returns the exit code when the binary %s',
    async (_, events, expected) => {
      const run = runNativeBinary(process.execPath, []);
      child.emit('spawn');
      for (const [event, value] of events) child.emit(event as string, value);

      expect(await run).toEqual({ started: true, exitCode: expected });
    }
  );

  it('reports a binary that cannot start', async () => {
    const error = new Error('spawn ENOENT');

    const run = runNativeBinary('/missing/gt-linux-x64', []);
    child.emit('error', error);
    child.emit('close', -2);

    expect(await run).toEqual({ started: false, error });
  });

  it('reports a spawn that throws', async () => {
    const error = new Error('spawn UNKNOWN');
    spawnMock.mockImplementation(() => {
      throw error;
    });

    expect(await runNativeBinary('/blocked/gt-win32-x64.exe', [])).toEqual({
      started: false,
      error,
    });
  });

  it.skipIf(process.platform === 'win32')(
    'makes a binary without the execute bit executable',
    async () => {
      const binary = path.join(tempDir(), 'gt-linux-x64');
      writeFileSync(binary, '');
      chmodSync(binary, 0o644);

      const run = runNativeBinary(binary, []);
      child.emit('spawn');
      child.emit('close', 0);
      await run;

      expect(statSync(binary).mode & 0o777).toBe(0o755);
    }
  );
});

describe('isMuslLinux', () => {
  it.each([
    ['/lib/ld-musl-x86_64.so.1', true],
    ['/lib/ld-musl-aarch64.so.1', true],
    ['/lib64/ld-linux-x86-64.so.2', false],
    ['/lib/ld-linux-aarch64.so.1', false],
  ])('reads the libc from the interpreter %s', (interpreter, expected) => {
    // The report says the opposite, so only the interpreter can give the answer.
    mockReportHeader(expected ? { glibcVersionRuntime: '2.39' } : {});

    expect(isMuslLinux(() => `\x7fELF\0\0${interpreter}\0`)).toBe(expected);
  });

  it.each([
    [{ glibcVersionRuntime: '2.39' }, false],
    [{}, true],
  ])('falls back to the diagnostic report header %j', (header, expected) => {
    mockReportHeader(header);

    expect(isMuslLinux(() => undefined)).toBe(expected);
  });

  function mockReportHeader(header: { glibcVersionRuntime?: string }) {
    vi.spyOn(process.report, 'getReport').mockReturnValue({
      header,
    } as ReturnType<typeof process.report.getReport>);
  }
});
