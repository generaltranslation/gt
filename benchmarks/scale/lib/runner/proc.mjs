import { execFile, spawn } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const children = new Set();

export function killAll(signal = 'SIGTERM') {
  for (const pid of children) {
    try {
      process.kill(-pid, signal);
    } catch {
      // Already gone.
    }
  }
  children.clear();
}

export function installSignalHandlers() {
  process.on('exit', () => killAll('SIGKILL'));
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      killAll('SIGKILL');
      process.exit(128 + (signal === 'SIGINT' ? 2 : 15));
    });
  }
}

export function log(message) {
  process.stdout.write(`${message}\n`);
}

function openLog(logFile) {
  if (!logFile) return undefined;
  mkdirSync(dirname(logFile), { recursive: true });
  return createWriteStream(logFile, { flags: 'a' });
}

export function spawnTracked(command, args, { cwd, env, logFile } = {}) {
  const stream = openLog(logFile);
  stream?.write(`\n$ ${command} ${args.join(' ')}  (cwd: ${cwd})\n`);
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...env },
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.add(child.pid);
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
    stream?.write(chunk);
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
    stream?.write(chunk);
  });
  const exited = new Promise((resolve) => {
    child.on('close', (code, signal) => {
      children.delete(child.pid);
      stream?.end();
      resolve({ code, signal });
    });
  });
  return {
    child,
    pid: child.pid,
    exited,
    output: () => ({ stdout, stderr }),
    stop: async () => {
      if (children.has(child.pid)) {
        try {
          process.kill(-child.pid, 'SIGTERM');
        } catch {
          // Already gone.
        }
        const timer = setTimeout(() => {
          try {
            process.kill(-child.pid, 'SIGKILL');
          } catch {
            // Already gone.
          }
        }, 5000);
        await exited;
        clearTimeout(timer);
      }
    },
  };
}

export async function run(command, args, options = {}) {
  const handle = spawnTracked(command, args, options);
  const { code, signal } = await handle.exited;
  const { stdout, stderr } = handle.output();
  if (code !== 0) {
    const tail = `${stdout}\n${stderr}`.trim().split('\n').slice(-30);
    throw new Error(
      `${command} ${args.join(' ')} failed (${signal ?? `exit ${code}`}) in ${options.cwd}\n${tail.join('\n')}${options.logFile ? `\nFull log: ${options.logFile}` : ''}`
    );
  }
  return { stdout, stderr };
}

export async function capture(command, args, cwd) {
  const { stdout } = await execFileAsync(command, args, {
    cwd,
    maxBuffer: 64 * 1024 * 1024,
  });
  return stdout.trim();
}

export async function treeRss(rootPids) {
  const { stdout } = await execFileAsync(
    'ps',
    ['-A', '-o', 'pid=,ppid=,rss='],
    {
      maxBuffer: 16 * 1024 * 1024,
    }
  );
  const childrenOf = new Map();
  const rssOf = new Map();
  for (const line of stdout.split('\n')) {
    const [pid, ppid, rss] = line.trim().split(/\s+/).map(Number);
    if (!Number.isFinite(pid)) continue;
    rssOf.set(pid, rss * 1024);
    if (!childrenOf.has(ppid)) childrenOf.set(ppid, []);
    childrenOf.get(ppid).push(pid);
  }
  return rootPids.map((root) => {
    let total = 0;
    const stack = [root];
    const seen = new Set();
    while (stack.length > 0) {
      const pid = stack.pop();
      if (seen.has(pid)) continue;
      seen.add(pid);
      total += rssOf.get(pid) ?? 0;
      stack.push(...(childrenOf.get(pid) ?? []));
    }
    return total;
  });
}

export function sampleRss(rootPids, intervalMs) {
  const peaks = rootPids.map(() => 0);
  const samples = rootPids.map(() => []);
  let inFlight = false;
  const tick = async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      const values = await treeRss(rootPids);
      values.forEach((value, index) => {
        peaks[index] = Math.max(peaks[index], value);
        samples[index].push(value);
      });
    } catch {
      // ps can fail transiently while processes exit.
    } finally {
      inFlight = false;
    }
  };
  const timer = setInterval(tick, intervalMs);
  void tick();
  return {
    stop: async () => {
      clearInterval(timer);
      while (inFlight) await new Promise((r) => setTimeout(r, 10));
      return { peaks, samples };
    },
  };
}
