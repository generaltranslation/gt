import { spawn } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';

// Must match BINARY_TARGETS in scripts/binary-packages.mjs.
export const NATIVE_TARGETS: readonly string[] = [
  'darwin-arm64',
  'darwin-x64',
  'linux-arm64',
  'linux-x64',
  'win32-x64',
];

export type Host = {
  platform: NodeJS.Platform;
  arch: string;
  isMusl: () => boolean;
};

export type LaunchCliOptions = {
  command: string;
  /** `import.meta.url` of the package's launcher, so its own platform packages resolve. */
  launcherUrl: string;
  runJsCli: () => Promise<unknown>;
  args?: string[];
  host?: Host;
};

const currentHost: Host = {
  platform: process.platform,
  arch: process.arch,
  isMusl: isMuslLinux,
};

/** Resolves to the exit code of this platform's binary, or runs the JavaScript CLI and resolves to `undefined` when no binary can run. */
export async function launchCli({
  command,
  launcherUrl,
  runJsCli,
  args = process.argv.slice(2),
  host = currentHost,
}: LaunchCliOptions): Promise<number | undefined> {
  const musl = host.platform === 'linux' && host.isMusl();
  const target = `${host.platform}-${host.arch}`;
  const supported = !musl && NATIVE_TARGETS.includes(target);
  const binaryPath = supported
    ? findNativeBinary(command, target, launcherUrl)
    : undefined;
  if (!binaryPath) {
    return fallBackToJsCli(
      supported
        ? createMissingBinaryWarning(command, target)
        : createUnsupportedPlatformWarning(
            command,
            musl ? `${target}-musl` : target
          ),
      runJsCli
    );
  }
  const run = await runNativeBinary(binaryPath, args);
  if (run.started) return run.exitCode;
  return fallBackToJsCli(
    createStartFailureWarning(command, binaryPath, run.error),
    runJsCli
  );
}

export function findNativeBinary(
  command: string,
  target: string,
  launcherUrl: string
): string | undefined {
  const binary = `${command}-${target}${target.startsWith('win32-') ? '.exe' : ''}`;
  const packageDir = join(dirname(fileURLToPath(launcherUrl)), '..', '..');
  const platformPackage = `@generaltranslation/${command}-${target}`;
  // bin:prep pins every platform package to the release's own version, and
  // another release's platform package can be hoisted where this one resolves.
  const pinnedVersion = readManifest(join(packageDir, 'package.json'))?.version;
  const candidates: string[] = [];
  try {
    const manifest = createRequire(launcherUrl).resolve(
      `${platformPackage}/package.json`
    );
    if (
      pinnedVersion !== undefined &&
      readManifest(manifest)?.version === pinnedVersion
    ) {
      candidates.push(join(dirname(manifest), 'bin', binary));
    }
  } catch {
    // Not installed: optional dependencies were omitted, or the package manager skipped it.
  }
  // `pnpm run build:bin` writes the binaries into the package itself.
  candidates.push(join(packageDir, 'binaries', binary));
  return candidates.find((candidate) => existsSync(candidate));
}

export type NativeRun =
  | { started: true; exitCode: number }
  | { started: false; error: unknown };

export function runNativeBinary(
  binaryPath: string,
  args: string[]
): Promise<NativeRun> {
  if (process.platform !== 'win32') makeExecutable(binaryPath);
  return new Promise((resolve) => {
    let started = false;
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(binaryPath, args, { stdio: 'inherit' });
    } catch (error) {
      // Node throws instead of emitting `error` for failures other than EACCES, EAGAIN, EMFILE, ENFILE and ENOENT.
      resolve({ started: false, error });
      return;
    }
    child.on('spawn', () => {
      started = true;
    });
    child.on('error', (error) => {
      if (!started) resolve({ started: false, error });
    });
    child.on('close', (code) =>
      resolve({ started: true, exitCode: code ?? 1 })
    );
  });
}

async function fallBackToJsCli(
  warning: string,
  runJsCli: () => Promise<unknown>
): Promise<undefined> {
  console.warn(warning);
  await runJsCli();
  return undefined;
}

function readManifest(path: string): { version?: string } | undefined {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
}

/** Whether this Node.js links musl, whose systems cannot run the glibc binaries. */
export function isMuslLinux(
  readInterpreter: () => string | undefined = readNodeInterpreter
): boolean {
  const interpreter = readInterpreter();
  if (interpreter?.includes('/ld-musl-')) return true;
  if (interpreter?.includes('/ld-linux-')) return false;
  try {
    const report = process.report?.getReport() as
      | { header?: { glibcVersionRuntime?: string } }
      | undefined;
    if (report?.header) return report.header.glibcVersionRuntime === undefined;
  } catch {
    // Some embedders have no process.report.
  }
  return existsSync('/etc/alpine-release');
}

// The ELF interpreter path in Node's first 2 KB names its libc without the cost
// of a diagnostic report on every start.
function readNodeInterpreter(): string | undefined {
  try {
    const fd = openSync('/proc/self/exe', 'r');
    try {
      const head = Buffer.alloc(2048);
      return head.toString('latin1', 0, readSync(fd, head, 0, head.length, 0));
    } finally {
      closeSync(fd);
    }
  } catch {
    return undefined;
  }
}

function makeExecutable(binaryPath: string): void {
  try {
    if (!(statSync(binaryPath).mode & 0o100)) chmodSync(binaryPath, 0o755);
  } catch {
    // Spawning reports a more useful error than this would.
  }
}

function createMissingBinaryWarning(command: string, target: string): string {
  return createDiagnosticMessage({
    source: command,
    severity: 'Warning',
    whatHappened: `The ${command} binary for ${target} is not installed`,
    reassurance: 'Running the JavaScript CLI instead',
    fix: `Reinstall ${command}@bin with optional dependencies enabled to use the binary`,
  });
}

function createUnsupportedPlatformWarning(
  command: string,
  target: string
): string {
  return createDiagnosticMessage({
    source: command,
    severity: 'Warning',
    whatHappened: `${command} has no binary for ${target}`,
    reassurance: 'Running the JavaScript CLI instead',
    wayOut: `Install ${command}@latest to run the JavaScript CLI without this warning`,
  });
}

function createStartFailureWarning(
  command: string,
  binaryPath: string,
  error: unknown
): string {
  return createDiagnosticMessage({
    source: command,
    severity: 'Warning',
    whatHappened: `Could not start the ${command} binary at ${binaryPath}`,
    reassurance: 'Running the JavaScript CLI instead',
    details: formatDiagnosticErrorDetails(error),
  });
}
