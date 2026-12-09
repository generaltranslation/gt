import { parentPort, workerData } from 'node:worker_threads';
import chalk from 'chalk';
import { leaveTypesToMainThread } from '../jsx/utils/typeChecker.js';
import { scanFiles } from './scanFiles.js';
import type { ScanWorkerData, ScanWorkerResponse } from './scanPool.js';

const { context, colorLevel } = workerData as ScanWorkerData;

// A thread has no terminal to detect colors from, and messages are compared with the main thread's.
chalk.level = colorLevel;

// A program of a large project takes more memory than a thread is given.
leaveTypesToMainThread();

parentPort!.on('message', async (files: string[]) => {
  const response: ScanWorkerResponse = [];
  for (const file of files) {
    try {
      response.push(await scanFiles([file], context));
    } catch {
      response.push(null);
    }
  }
  parentPort!.postMessage(response);
});
