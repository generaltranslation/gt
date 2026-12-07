import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { benchmarkLocale, type BuiltApp } from './app.ts';
import { resultPrefix } from './bench-kit/node.ts';
import { capture, log } from './exec.ts';
import { countRenderedTranslations } from './pseudoTranslate.ts';
import type {
  HttpMeasure,
  MeasureResult,
  NodeMeasure,
  RefName,
} from './types.ts';

export type MeasureSettings = {
  /** Paired requests per page per round. */
  httpPairs: number;
  /** Unmeasured requests per page per server before each round. */
  httpWarmup: number;
  /** Timed batches per node process. */
  nodeSamples: number;
};

/** Whether `log` holds a diagnostic that a GT package formatted with `createDiagnosticMessage()`: `<source> <Severity>:` or, without a severity, `<source>:`. */
export function logsGTDiagnostic(log: string, sources: string[]): boolean {
  const names = sources
    .map((source) => source.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'))
    .join('|');
  return new RegExp(
    `(?:^|\\s)(?:${names})(?: \\([^)]*\\))?(?: (?:Error|Warning))?:`
  ).test(log);
}

/** The installed GT packages' names, plus `GT`, which `generaltranslation` uses as its own errors' source. */
function diagnosticSources(app: BuiltApp): string[] {
  const packages = Object.keys(app.ref.tarballs);
  return packages.includes('generaltranslation')
    ? [...packages, 'GT']
    : packages;
}

export type Server = {
  ref: RefName;
  diagnosticSources: string[];
  origin: string;
  child: ChildProcess;
  stderr: string[];
  /** How many `stderr` chunks a page check has read; it starts at 0 so the first check also reads startup output. */
  checkedLog: number;
};

const requestHeaders = { 'accept-language': benchmarkLocale };

/** The app template's route handler, which renders no GT code and is never a measured page. */
export const readinessPath = '/health';

/** Polls the readiness route, for up to a minute or until `isRunning` turns false, until it answers with this server's `token`. */
export async function waitUntilReady(
  origin: string,
  isRunning: () => boolean,
  token: string,
  timeoutMs = 60_000
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && isRunning()) {
    try {
      const response = await fetch(`${origin}${readinessPath}`, {
        signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
      });
      if (response.ok && (await response.text()) === token) return true;
    } catch {
      // The server is not listening yet.
    }
    await delay(200);
  }
  return false;
}

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

/** Starts `next start` on `port`, or on a free port when it is left out. */
export async function startServer(
  app: BuiltApp,
  fixedPort: number | undefined
): Promise<Server> {
  if (!existsSync(app.dir)) {
    throw new Error(`${app.ref.name} app missing; rerun without --skip-build`);
  }
  const port = fixedPort ?? (await findFreePort());
  const token = randomUUID();
  const child = spawn(
    'node',
    ['node_modules/next/dist/bin/next', 'start', '-p', String(port)],
    {
      cwd: app.dir,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        GT_BENCH_SERVER_TOKEN: token,
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    }
  );
  let spawnError: Error | undefined;
  child.once('error', (error) => {
    spawnError = error;
  });
  const stderr: string[] = [];
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr.push(chunk.toString());
    process.stderr.write(chunk);
  });
  const origin = `http://127.0.0.1:${port}`;
  const isRunning = () => child.exitCode === null && !spawnError;
  if (await waitUntilReady(origin, isRunning, token)) {
    return {
      ref: app.ref.name,
      diagnosticSources: diagnosticSources(app),
      origin,
      child,
      stderr,
      checkedLog: 0,
    };
  }
  const exitCode = child.exitCode;
  child.kill('SIGKILL');
  const lastLine = stderr.join('').trim().split('\n').at(-1)?.slice(0, 160);
  throw new Error(
    `${app.ref.name} server failed to start: ${spawnError ? spawnError.message : exitCode === null ? `no answer on ${readinessPath} within a minute` : `next start exited with ${exitCode}`}${lastLine ? ` (${lastLine.replaceAll('|', '/')})` : ''}`
  );
}

export async function startAll<T>(
  starters: (() => Promise<T>)[],
  stop: (started: T) => Promise<void>
): Promise<T[]> {
  const started: T[] = [];
  try {
    for (const start of starters) started.push(await start());
  } catch (error) {
    await Promise.all(started.map(stop));
    throw error;
  }
  return started;
}

export async function stopServer(server: Server): Promise<void> {
  if (server.child.exitCode !== null) return;
  const exited = new Promise((resolve) => server.child.once('exit', resolve));
  server.child.kill('SIGTERM');
  await Promise.race([exited, delay(5000)]);
  if (server.child.exitCode === null) server.child.kill('SIGKILL');
}

async function request(
  server: Server,
  path: string
): Promise<{ elapsed: number; body: string }> {
  const start = performance.now();
  const response = await fetch(`${server.origin}${path}`, {
    headers: requestHeaders,
  });
  const body = await response.text();
  const elapsed = performance.now() - start;
  if (response.status !== 200) {
    throw new Error(`${path} answered ${response.status} on ${server.ref}`);
  }
  return { elapsed, body };
}

function checkTranslated(
  server: Server,
  { path, messages }: HttpMeasure,
  body: string
): void {
  const translated = countRenderedTranslations(body);
  if (translated !== messages) {
    throw new Error(
      `${path} rendered ${translated} of ${messages} messages translated on ${server.ref}`
    );
  }
}

async function readNewLog(server: Server): Promise<string> {
  await delay(100);
  const log = server.stderr.slice(server.checkedLog).join('');
  server.checkedLog = server.stderr.length;
  return log;
}

async function checkLog(server: Server, path: string): Promise<void> {
  if (logsGTDiagnostic(await readNewLog(server), server.diagnosticSources)) {
    throw new Error(`${path} logged a GT diagnostic on ${server.ref}`);
  }
}

/** Throws unless the page renders every message translated and logs no GT diagnostic. */
export async function checkPage(
  server: Server,
  measure: HttpMeasure
): Promise<void> {
  const { path } = measure;
  const response = await fetch(`${server.origin}${path}`, {
    headers: requestHeaders,
  });
  const body = await response.text();
  const log = await readNewLog(server);
  if (response.status !== 200) {
    throw new Error(`${path} answered ${response.status} on ${server.ref}`);
  }
  checkTranslated(server, measure, body);
  if (logsGTDiagnostic(log, server.diagnosticSources)) {
    throw new Error(`${path} logged a GT diagnostic on ${server.ref}`);
  }
}

/** Runs `check` on every server, so each server's log is read for this page, then throws the first failure. */
async function checkEvery(
  servers: Server[],
  check: (server: Server) => Promise<void>
): Promise<void> {
  const failures: unknown[] = [];
  for (const server of servers) {
    await check(server).catch((error: unknown) => failures.push(error));
  }
  if (failures.length > 0) throw failures[0];
}

async function warmUp(
  servers: Server[],
  measure: HttpMeasure,
  settings: MeasureSettings
): Promise<void> {
  for (let index = 0; index < settings.httpWarmup; index++) {
    for (const server of servers) await request(server, measure.path);
  }
}

/** Requests the page from both servers in pairs, in a random order within each pair, then checks every timed response rendered translated. */
async function measureHttp(
  servers: Record<RefName, Server>,
  measure: HttpMeasure,
  settings: MeasureSettings
): Promise<Record<RefName, number[]>> {
  const samples: Record<RefName, number[]> = { base: [], head: [] };
  const bodies: Record<RefName, string[]> = { base: [], head: [] };
  for (let index = 0; index < settings.httpPairs; index++) {
    const order: RefName[] =
      Math.random() < 0.5 ? ['base', 'head'] : ['head', 'base'];
    for (const ref of order) {
      const { elapsed, body } = await request(servers[ref], measure.path);
      samples[ref].push(elapsed);
      bodies[ref].push(body);
    }
  }
  for (const ref of ['base', 'head'] as const) {
    for (const body of bodies[ref]) {
      checkTranslated(servers[ref], measure, body);
    }
  }
  return samples;
}

/** Warms up and times one page on both servers, checking its render first when `checkRender` is set and failing it on any GT diagnostic its requests logged. */
export async function measurePage(
  servers: Record<RefName, Server>,
  measure: HttpMeasure,
  settings: MeasureSettings,
  checkRender: boolean
): Promise<Record<RefName, number[]>> {
  const all = Object.values(servers);
  if (checkRender) {
    await checkEvery(all, (server) => checkPage(server, measure));
  }
  try {
    await warmUp(all, measure, settings);
    const samples = await measureHttp(servers, measure, settings);
    await checkEvery(all, (server) => checkLog(server, measure.path));
    return samples;
  } catch (error) {
    await Promise.all(all.map(readNewLog));
    throw error;
  }
}

/** Starts a fresh pair of servers and measures each page on them. */
export async function measurePages(
  start: () => Promise<Record<RefName, Server>>,
  results: MeasureResult[],
  settings: MeasureSettings,
  checkRender: boolean
): Promise<void> {
  if (results.every((result) => result.error)) return;
  let servers: Record<RefName, Server>;
  try {
    servers = await start();
  } catch (error) {
    for (const result of results) {
      result.error ??= `not comparable: ${error instanceof Error ? error.message : String(error)}`;
      log(`  ${result.benchmarkId} › ${result.measure.label}: ${result.error}`);
    }
    return;
  }
  try {
    for (const result of results) {
      if (result.error || result.measure.kind !== 'http') continue;
      const measure = result.measure;
      try {
        result.rounds.push(
          await measurePage(servers, measure, settings, checkRender)
        );
        log(`  ${result.benchmarkId} › ${measure.label}`);
      } catch (error) {
        result.error = error instanceof Error ? error.message : String(error);
        log(`  ${result.benchmarkId} › ${measure.label}: ${result.error}`);
      }
    }
  } finally {
    await stopServer(servers.base);
    await stopServer(servers.head);
  }
}

/** Runs the measure's program in a fresh process. */
export async function measureNode(
  app: BuiltApp,
  measure: NodeMeasure,
  settings: MeasureSettings
): Promise<number[]> {
  if (!existsSync(app.dir)) {
    throw new Error(
      `not comparable: ${app.ref.name} app missing; rerun without --skip-build`
    );
  }
  const result = await capture('node', [app.nodePrograms[measure.entry]], {
    cwd: app.dir,
    env: {
      NODE_ENV: 'production',
      BENCH_SAMPLES: String(settings.nodeSamples),
      ...measure.env,
    },
  });
  const line = result.stdout
    .split('\n')
    .find((candidate) => candidate.startsWith(resultPrefix));
  if (result.code !== 0 || !line) {
    log(result.stdout);
    log(result.stderr);
    throw new Error(
      `${measure.entry} exited with ${result.code} on ${app.ref.name}`
    );
  }
  return JSON.parse(line.slice(resultPrefix.length)) as number[];
}
