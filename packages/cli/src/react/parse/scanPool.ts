import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import chalk from 'chalk';
import { scanFiles, type ScanContext, type ScanResult } from './scanFiles.js';

export type ScanWorkerData = {
  context: ScanContext;
  colorLevel: typeof chalk.level;
};

export type ScanWorkerResponse = { result: ScanResult } | { failed: true };

const WORKER_URL = new URL('./scanWorker.js', import.meta.url);

/** Files are scanned in chunks of this many. */
const CHUNK = 64;

/** A thread is worth starting for this many files: it takes longer to start than to scan fewer. */
const FILES_PER_THREAD = 1000;

/** More threads than this add memory faster than they save time. */
const MAX_THREADS = 4;

const MB = 1024 * 1024;

/**
 * The heap a scan thread may grow to, in MB. Without a limit a thread grows
 * its heap toward the process default, mostly with garbage it has not
 * collected yet.
 */
const THREAD_HEAP_MB = 512;

/** What a thread is planned to take in all, about: its heap, the parser's buffers, native memory. */
const THREAD_MEMORY = (THREAD_HEAP_MB + 256) * MB;

/**
 * How many threads scan `fileCount` files: none for a small project, else up
 * to `MAX_THREADS`, as many as the spare cores and half the memory hold.
 * `GT_SCAN_THREADS` sets it, e.g. to 0 to scan in the main thread.
 */
export function scanThreads(
  fileCount: number,
  workerUrl: URL = WORKER_URL
): number {
  // Run from the TypeScript sources or a standalone binary, there is no worker file to start.
  if (!fs.existsSync(fileURLToPath(workerUrl))) return 0;

  const configured = process.env.GT_SCAN_THREADS;
  if (configured !== undefined && configured !== '') {
    const threads = Number(configured);
    if (Number.isInteger(threads) && threads >= 0) return threads;
  }

  const threads = Math.min(
    MAX_THREADS,
    os.availableParallelism() - 1,
    Math.floor(availableMemory() / 2 / THREAD_MEMORY),
    Math.floor(fileCount / FILES_PER_THREAD)
  );

  return threads >= 2 ? threads : 0;
}

/** The memory the process may take, in bytes: the host's, or less in a container. */
function availableMemory(): number {
  const total = os.totalmem();
  // 0 or undefined when there is no limit, or more than the host has.
  const constrained = process.constrainedMemory() as number | undefined;

  return constrained ? Math.min(constrained, total) : total;
}

function chunksOf(files: readonly string[]): string[][] {
  const chunks: string[][] = [];
  for (let start = 0; start < files.length; start += CHUNK) {
    chunks.push(files.slice(start, start + CHUNK));
  }

  return chunks;
}

/** Lets timers and I/O of the caller run: a scan is synchronous. */
const yieldToEventLoop = () =>
  new Promise<void>((resolve) => setImmediate(resolve));

/**
 * Scans `files` in the main thread and gives the results in file order, one
 * per chunk, yielding to the event loop between chunks.
 */
export async function scanFilesInMainThread(
  files: readonly string[],
  context: ScanContext
): Promise<ScanResult[]> {
  const results: ScanResult[] = [];
  for (const chunk of chunksOf(files)) {
    results.push(scanFiles(chunk, context));
    await yieldToEventLoop();
  }

  return results;
}

/**
 * Scans `files` in `threads` worker threads and gives the results in file
 * order, one per chunk. A chunk whose thread fails, e.g. for want of memory,
 * is scanned again in the main thread.
 */
export async function scanFilesInThreads(
  files: readonly string[],
  context: ScanContext,
  threads: number,
  workerUrl: URL = WORKER_URL,
  heapMb: number = THREAD_HEAP_MB
): Promise<ScanResult[]> {
  const chunks = chunksOf(files);
  const results: (ScanResult | undefined)[] = [];
  const workerData: ScanWorkerData = { context, colorLevel: chalk.level };
  let next = 0;

  const runThread = () =>
    new Promise<void>((resolve) => {
      let worker: Worker;
      try {
        worker = new Worker(workerUrl, {
          workerData,
          resourceLimits: { maxOldGenerationSizeMb: heapMb },
        });
      } catch {
        // Threads cannot start here, e.g. under Node's permission model.
        resolve();
        return;
      }
      let current: number | undefined;

      const sendNext = () => {
        if (next >= chunks.length) {
          current = undefined;
          void worker.terminate();
          return;
        }
        current = next++;
        worker.postMessage(chunks[current]);
      };

      worker.on('message', (response: ScanWorkerResponse) => {
        if ('result' in response) results[current!] = response.result;
        sendNext();
      });
      // Its unfinished chunk stays without a result.
      worker.on('error', () => undefined);
      worker.on('exit', () => resolve());

      sendNext();
    });

  await Promise.all(Array.from({ length: threads }, runThread));

  const scanned: ScanResult[] = [];
  for (const [index, chunk] of chunks.entries()) {
    const result = results[index];
    if (result) {
      scanned.push(result);
      continue;
    }
    scanned.push(scanFiles(chunk, context));
    await yieldToEventLoop();
  }

  return scanned;
}
