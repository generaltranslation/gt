import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import chalk from 'chalk';
import {
  scanFiles,
  yieldToEventLoop,
  type ScanContext,
  type ScanResult,
} from './scanFiles.js';

export type ScanWorkerData = {
  context: ScanContext;
  colorLevel: typeof chalk.level;
};

/**
 * The result of each file of a chunk, or null for a file the thread could not
 * scan: one whose messages read a type, or one that makes the scan throw.
 */
export type ScanWorkerResponse = (ScanResult | null)[];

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

/**
 * The young generation a scan thread may grow to, in MB. Without a limit it
 * follows the host's memory, 192 MB on a 128 GB host, and fills with syntax
 * trees that are garbage one file later.
 */
const THREAD_YOUNG_MB = 16;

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

/**
 * Scans `files` in the main thread and gives the results in file order, one
 * per file, yielding to the event loop between chunks.
 */
export async function scanFilesInMainThread(
  files: readonly string[],
  context: ScanContext
): Promise<ScanResult[]> {
  const results: ScanResult[] = [];
  for (const chunk of chunksOf(files)) {
    for (const file of chunk) results.push(await scanFiles([file], context));
    await yieldToEventLoop();
  }

  return results;
}

/**
 * Scans `files` in `threads` worker threads and gives the results in file
 * order, one per file. A chunk whose thread fails, e.g. for want of memory,
 * and a file a thread could not scan are scanned in the main thread, which
 * alone reads types and where an error fails the scan. It scans them in file
 * order while the threads go on with later chunks.
 */
export async function scanFilesInThreads(
  files: readonly string[],
  context: ScanContext,
  threads: number,
  workerUrl: URL = WORKER_URL,
  heapMb: number = THREAD_HEAP_MB
): Promise<ScanResult[]> {
  const chunks = chunksOf(files);
  // What a thread gives for each chunk, or undefined once no thread will.
  const settle: ((response?: ScanWorkerResponse) => void)[] = [];
  const responses = chunks.map(
    (_, index) =>
      new Promise<ScanWorkerResponse | undefined>((resolve) => {
        settle[index] = resolve;
      })
  );
  const workerData: ScanWorkerData = { context, colorLevel: chalk.level };
  let next = 0;

  const runThread = () =>
    new Promise<void>((resolve) => {
      let worker: Worker;
      try {
        worker = new Worker(workerUrl, {
          workerData,
          resourceLimits: {
            maxOldGenerationSizeMb: heapMb,
            maxYoungGenerationSizeMb: THREAD_YOUNG_MB,
          },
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
        if (current !== undefined) settle[current]?.(response);
        sendNext();
      });
      worker.on('error', () => undefined);
      worker.on('exit', () => {
        if (current !== undefined) settle[current]?.();
        resolve();
      });

      sendNext();
    });

  // The chunks no thread is left to take.
  void Promise.all(Array.from({ length: threads }, runThread)).then(() =>
    settle.forEach((settleChunk) => settleChunk())
  );

  const scanned: ScanResult[] = [];
  try {
    for (const [index, chunk] of chunks.entries()) {
      const fromThread = await responses[index];
      if (!fromThread) {
        scanned.push(...(await scanFilesInMainThread(chunk, context)));
        continue;
      }
      for (const [fileIndex, file] of chunk.entries()) {
        const result = fromThread[fileIndex];
        if (result) {
          scanned.push(result);
          continue;
        }
        scanned.push(await scanFiles([file], context));
        await yieldToEventLoop();
      }
    }
  } finally {
    // When the main thread's scan throws, the threads take no further chunk.
    next = chunks.length;
  }

  return scanned;
}
