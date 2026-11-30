import { spawn } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  existsSync,
  openSync,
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
    console.warn(
      supported
        ? createMissingBinaryWarning(command, target)
        : createUnsupportedPlatformWarning(
            command,
            musl ? `${target}-musl` : target
          )
    );
    await runJsCli();
    return undefined;
  }
  return runNativeBinary(command, binaryPath, args);
}

export function findNativeBinary(
  command: string,
  target: string,
  launcherUrl: string
): string | undefined {
  const binary = `${command}-${target}${target.startsWith('win32-') ? '.exe' : ''}`;
  const candidates: string[] = [];
  try {
    const manifest = createRequire(launcherUrl).resolve(
      `@generaltranslation/${command}-${target}/package.json`
    );
    candidates.push(join(dirname(manifest), 'bin', binary));
  } catch {
    // Not installed: optional dependencies were omitted, or the package manager skipped it.
  }
  // `pnpm run build:bin` writes the binaries into the package itself.
  candidates.push(
    join(dirname(fileURLToPath(launcherUrl)), '..', '..', 'binaries', binary)
  );
  return candidates.find((candidate) => existsSync(candidate));
}

export function runNativeBinary(
  command: string,
  binaryPath: string,
  args: string[]
): Promise<number> {
  if (process.platform !== 'win32') makeExecutable(binaryPath);
  return new Promise((resolve) => {
    const child = spawn(binaryPath, args, { stdio: 'inherit' });
    child.on('error', (error) => {
      console.error(createLaunchError(command, binaryPath, error));
      resolve(1);
    });
    child.on('close', (code) => resolve(code ?? 1));
  });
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

function createLaunchError(
  command: string,
  binaryPath: string,
  error: unknown
): string {
  return createDiagnosticMessage({
    source: command,
    severity: 'Error',
    whatHappened: `Could not run the ${command} binary at ${binaryPath}`,
    details: formatDiagnosticErrorDetails(error),
  });
}
