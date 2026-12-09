import { parentPort, workerData } from 'node:worker_threads';
import chalk from 'chalk';
import { scanFiles } from './scanFiles.js';
import type { ScanWorkerData, ScanWorkerResponse } from './scanPool.js';

const { context, colorLevel } = workerData as ScanWorkerData;

// A thread has no terminal to detect colors from, and messages are compared with the main thread's.
chalk.level = colorLevel;

parentPort!.on('message', (files: string[]) => {
  let response: ScanWorkerResponse;
  try {
    response = { result: scanFiles(files, context) };
  } catch {
    response = { failed: true };
  }
  parentPort!.postMessage(response);
});
