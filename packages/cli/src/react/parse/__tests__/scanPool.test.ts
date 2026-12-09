import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { afterEach, beforeEach, describe, test, expect, vi } from 'vitest';
import { collectScanResults } from '../createInlineUpdates.js';
import { scanFiles, type ScanContext } from '../scanFiles.js';
import {
  scanFilesInMainThread,
  scanFilesInThreads,
  scanThreads,
} from '../scanPool.js';
import { clearParsingCaches } from '../../jsx/utils/parseStringFunction.js';
import type { GTParsingFlags } from '../../../types/parsing.js';
import { Libraries } from '../../../types/libraries.js';

// Counts the scans the main thread runs: a thread's scans do not go through it.
vi.mock('../scanFiles.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../scanFiles.js')>();
  return { ...actual, scanFiles: vi.fn(actual.scanFiles) };
});

const FIXTURES = path.join(__dirname, '__fixtures__');
const fixture = (file: string) => path.join(FIXTURES, file);
const EXITING_WORKER = pathToFileURL(fixture('threads/exiting-worker.mjs'));
// Built by `pnpm build`, which CI runs before testing.
const BUILT_WORKER = path.join(
  __dirname,
  '../../../../dist/react/parse/scanWorker.js'
);

const context: ScanContext = {
  pkg: Libraries.GT_NEXT,
  parsingFlags: {} as GTParsingFlags,
  parsingOptions: {
    conditionNames: ['browser', 'module', 'import', 'require', 'default'],
  },
};

const sourceFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(js|jsx|ts|tsx)$/.test(entry.name) ? [full] : [];
  });

// More than one chunk of distinct files: seeds with and without errors, and fixtures that resolve into other files.
const files = [
  ...sourceFiles(path.join(__dirname, '../../../../../../tests/seeds')),
  ...sourceFiles(fixture('entry-points')),
  ...sourceFiles(fixture('context-props')),
  ...sourceFiles(fixture('mixed-callbacks')),
];

describe('scanThreads', () => {
  afterEach(() => vi.unstubAllEnvs());

  test('is 0 without a built worker file', () => {
    vi.stubEnv('GT_SCAN_THREADS', '4');
    expect(scanThreads(100_000, pathToFileURL(fixture('missing.js')))).toBe(0);
  });

  test('is 0 for a small project', () => {
    vi.stubEnv('GT_SCAN_THREADS', '');
    expect(scanThreads(100, EXITING_WORKER)).toBe(0);
  });

  test.each([
    ['0', 0],
    ['3', 3],
  ])('GT_SCAN_THREADS=%s gives %i', (configured, expected) => {
    vi.stubEnv('GT_SCAN_THREADS', configured);
    expect(scanThreads(100_000, EXITING_WORKER)).toBe(expected);
  });
});

describe('scanning in threads', () => {
  // A function in another file is extracted once per thread, then skipped from a cache.
  const serialScan = () => {
    clearParsingCaches();
    return collectScanResults([scanFiles(files, context)]);
  };
  beforeEach(() => {
    clearParsingCaches();
    vi.mocked(scanFiles).mockClear();
  });

  test.each([
    ['exit', EXITING_WORKER],
    ['cannot be started', new URL('https://example.com/worker.js')],
  ])(
    'chunks of threads that %s are scanned in the main thread',
    async (_, workerUrl) => {
      const results = await scanFilesInThreads(files, context, 2, workerUrl);

      expect(vi.mocked(scanFiles).mock.calls.length).toBe(results.length);
      expect(await collectScanResults(results)).toEqual(await serialScan());
    }
  );

  test('the main thread yields to the event loop between chunks', async () => {
    let chunksScannedAtFirstYield = -1;
    setImmediate(() => {
      chunksScannedAtFirstYield = vi.mocked(scanFiles).mock.calls.length;
    });

    const results = await scanFilesInMainThread(files, context);

    expect(results.length).toBeGreaterThan(1);
    expect(chunksScannedAtFirstYield).toBe(1);
    expect(await collectScanResults(results)).toEqual(await serialScan());
  });

  test('what several results report is kept once, at its first place', async () => {
    const result = (errors: string[], warnings: string[]) => ({
      updates: [],
      errors,
      warnings,
      sugarPropLocations: [],
      parseErrors: [],
    });

    expect(
      await collectScanResults([
        result(['b', 'a', 'b'], ['w']),
        result(['a', 'c'], ['w', 'v']),
      ])
    ).toEqual({ updates: [], errors: ['b', 'a', 'c'], warnings: ['w', 'v'] });
  });

  test.skipIf(!fs.existsSync(BUILT_WORKER))(
    'threads give what one pass in the main thread gives',
    async () => {
      const results = await scanFilesInThreads(
        files,
        context,
        2,
        pathToFileURL(BUILT_WORKER)
      );
      // Every chunk came from a thread, none from the fallback.
      expect(scanFiles).not.toHaveBeenCalled();

      const threaded = await collectScanResults(results);
      const serial = await serialScan();

      expect(results.length).toBeGreaterThan(1);
      expect(serial.updates.length).toBeGreaterThan(5);
      expect(serial.errors.length).toBeGreaterThan(0);
      expect(threaded).toEqual(serial);
    }
  );
});
