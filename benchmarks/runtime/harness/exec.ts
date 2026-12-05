import { execFileSync, spawn } from 'node:child_process';

export function log(message: string): void {
  process.stderr.write(`${message}\n`);
}

export function section(message: string): void {
  log(`\n=== ${message} ===`);
}

function mergeEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env = { ...process.env, ...overrides };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete env[key];
  }
  return env;
}

/** Runs a command to completion; with `quiet`, its output is shown only when it fails. */
export function run(
  command: string,
  args: string[],
  options: { cwd: string; env?: NodeJS.ProcessEnv; quiet?: boolean }
): string {
  try {
    const result = execFileSync(command, args, {
      cwd: options.cwd,
      env: mergeEnv(options.env),
      encoding: 'utf8',
      stdio: options.quiet ? 'pipe' : ['ignore', 2, 2],
      maxBuffer: 256 * 1024 * 1024,
    });
    return result ?? '';
  } catch (error) {
    if (options.quiet && error && typeof error === 'object') {
      const { stdout, stderr } = error as { stdout?: string; stderr?: string };
      process.stderr.write(`${stdout ?? ''}${stderr ?? ''}`);
    }
    throw error;
  }
}

export function capture(
  command: string,
  args: string[],
  options: { cwd: string; env?: NodeJS.ProcessEnv }
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: mergeEnv(options.env),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}
