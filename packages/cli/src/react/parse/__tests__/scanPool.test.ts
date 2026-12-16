import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  test,
  expect,
  vi,
} from 'vitest';
import { parse } from '@babel/parser';
import { collectScanResults } from '../createInlineUpdates.js';
import {
  resetScan,
  scanFiles,
  type ScanContext,
  type ScanResult,
} from '../scanFiles.js';
import {
  scanFilesInMainThread,
  scanFilesInThreads,
  scanThreads,
} from '../scanPool.js';
import { logger } from '../../../console/logger.js';
import type { ResolvedGTParsingFlags } from '../../../types/parsing.js';
import { Libraries } from '../../../types/libraries.js';

// Lets a test see when a file is parsed.
vi.mock('@babel/parser', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@babel/parser')>();
  return { ...actual, parse: vi.fn(actual.parse) };
});
const { parse: actualParse } =
  await vi.importActual<typeof import('@babel/parser')>('@babel/parser');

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
  validate: false,
  parsingFlags: {} as ResolvedGTParsingFlags,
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

// Files that cannot be read, which a scan must name: one it scans, one a tag is followed into from two files, and one <Derive> reads a function from.
const skippedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-scan-pool-'));
afterAll(() => fs.rmSync(skippedDir, { recursive: true, force: true }));
const UNFINISHED = 'export const unfinished =';
const followsLabels = `import { useGT } from 'gt-next';
import { labels } from './lib/labels';
export function Follows() {
  const t = useGT();
  return [t\`Followed\`, labels(t)];
}
`;
const skippedSources = {
  'a-follows.tsx': followsLabels,
  'broken.tsx': `import { T } from 'gt-next';\n${UNFINISHED}`,
  'derives.tsx': `import { T, Derive } from 'gt-next';
import { getName } from './lib/names';
export const Derives = () => <T>Hello <Derive>{getName()}</Derive></T>;
`,
  'z-follows.tsx': followsLabels,
  'lib/labels.ts': `export function labels(t: (s: TemplateStringsArray) => string) {
  return t\`Label\`;
}
${UNFINISHED}`,
  'lib/names.ts': `export const getName = () => 'Ada';\n${UNFINISHED}`,
};
fs.mkdirSync(path.join(skippedDir, 'lib'));
for (const [name, code] of Object.entries(skippedSources)) {
  fs.writeFileSync(path.join(skippedDir, name), code);
}
const skippedFile = (name: string) =>
  path.join(fs.realpathSync(skippedDir), name);

// More than one chunk of distinct files: seeds with and without errors, and fixtures that resolve into other files.
// The two files that follow a tag into the same unreadable file are in different chunks.
const files = [
  path.join(skippedDir, 'a-follows.tsx'),
  path.join(skippedDir, 'broken.tsx'),
  path.join(skippedDir, 'derives.tsx'),
  ...sourceFiles(path.join(__dirname, '../../../../../../tests/seeds')),
  ...sourceFiles(fixture('entry-points')),
  ...sourceFiles(fixture('context-props')),
  ...sourceFiles(fixture('mixed-callbacks')),
  path.join(skippedDir, 'z-follows.tsx'),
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
  const collectResults = (results: ScanResult[]) =>
    collectScanResults(results, false, undefined, context.pkg);
  // A function in another file is extracted once per thread, then skipped from a cache.
  const serialScan = async () => {
    resetScan();
    return collectResults([await scanFiles(files, context)]);
  };
  // Each unparsed file is logged when results are collected.
  const logged = vi.spyOn(logger, 'error');
  beforeEach(() => {
    resetScan();
    vi.mocked(scanFiles).mockClear();
    logged.mockReset().mockImplementation(() => {});
  });
  afterAll(() => logged.mockRestore());

  test.each([
    ['exit', EXITING_WORKER],
    ['cannot be started', new URL('https://example.com/worker.js')],
  ])(
    'chunks of threads that %s are scanned in the main thread',
    async (_, workerUrl) => {
      const results = await scanFilesInThreads(files, context, 2, workerUrl);

      expect(vi.mocked(scanFiles).mock.calls.length).toBe(results.length);
      expect(await collectResults(results)).toEqual(await serialScan());
    }
  );

  test('the main thread yields to the event loop between chunks', async () => {
    // Files that reach the parser yield before parsing, hiding the chunk boundary.
    const unparsed = Array<string>(65).fill(fixture('entry-points/plain.tsx'));
    let filesScannedAtFirstYield = -1;
    setImmediate(() => {
      filesScannedAtFirstYield = vi.mocked(scanFiles).mock.calls.length;
    });

    await scanFilesInMainThread(unparsed, context);

    expect(filesScannedAtFirstYield).toBe(64);
  });

  test('the main thread returns one result per file matching a single pass', async () => {
    const results = await scanFilesInMainThread(files, context);

    expect(results).toHaveLength(files.length);
    expect(await collectResults(results)).toEqual(await serialScan());
  });

  test('a scan returns to the event loop before it parses each file', async () => {
    const scanned = [fixture('context-props/page.tsx')];
    // The first scan loads what later ones find cached, which takes turns of its own.
    await scanFiles(scanned, context);
    let turned = false;
    const turnedBeforeParse: boolean[] = [];
    vi.mocked(parse).mockImplementation((code, options) => {
      turnedBeforeParse.push(turned);
      turned = false;
      setImmediate(() => {
        turned = true;
      });
      return actualParse(code, options);
    });
    setImmediate(() => {
      turned = true;
    });

    await scanFiles([...scanned, ...scanned, ...scanned], context);
    vi.mocked(parse).mockReset();

    expect(turnedBeforeParse).toEqual([true, true, true]);
  });

  test('what several results report is kept once, at its first place', async () => {
    const result = (
      errors: string[],
      warnings: string[],
      skippedFiles: string[]
    ) => ({
      updates: [],
      errors,
      warnings,
      skippedFiles,
      parseErrors: [],
    });

    expect(
      await collectResults([
        result(['b', 'a', 'b'], ['w'], ['y.ts', 'x.ts']),
        result(['a', 'c'], ['w', 'v'], ['x.ts', 'z.ts']),
      ])
    ).toEqual({
      updates: [],
      errors: ['b', 'a', 'c'],
      warnings: ['w', 'v'],
      skippedFiles: ['y.ts', 'x.ts', 'z.ts'],
    });
  });

  // A thread reads no types, so the file with a derive() value is scanned in the main thread.
  const TYPED_FILE = fixture('entry-points/page.tsx');

  test.skipIf(!fs.existsSync(BUILT_WORKER))(
    'threads give what one pass in the main thread gives',
    async () => {
      const untyped = files.filter((file) => file !== TYPED_FILE);
      const results = await scanFilesInThreads(
        untyped,
        context,
        2,
        pathToFileURL(BUILT_WORKER)
      );
      // Every chunk came from a thread, none from the fallback.
      expect(scanFiles).not.toHaveBeenCalled();

      const threaded = await collectResults(results);
      resetScan();
      const serial = await collectResults([await scanFiles(untyped, context)]);

      expect(results.length).toBeGreaterThan(1);
      expect(serial.updates.length).toBeGreaterThan(5);
      expect(serial.errors.length).toBeGreaterThan(0);
      expect(serial.skippedFiles.length).toBe(3);
      expect(threaded).toEqual(serial);
      expect(logged).toHaveBeenCalledWith(
        expect.stringContaining('broken.tsx')
      );
    }
  );

  test.skipIf(!fs.existsSync(BUILT_WORKER))(
    'a file whose messages read a type is scanned in the main thread, in its place',
    async () => {
      const results = await scanFilesInThreads(
        files,
        context,
        2,
        pathToFileURL(BUILT_WORKER)
      );
      expect(
        vi.mocked(scanFiles).mock.calls.map(([scanned]) => scanned)
      ).toEqual([[TYPED_FILE]]);

      const threaded = await collectResults(results);
      const serial = await serialScan();

      expect(
        serial.updates.some(
          (update) => update.source === 'We went to the beach today'
        )
      ).toBe(true);
      expect(threaded).toEqual(serial);
    }
  );

  test.skipIf(!fs.existsSync(BUILT_WORKER))(
    'a file that makes a thread throw fails the scan, in the main thread',
    async () => {
      const missing = path.join(skippedDir, 'missing.tsx');

      await expect(
        scanFilesInThreads(
          [...files, missing],
          context,
          2,
          pathToFileURL(BUILT_WORKER)
        )
      ).rejects.toThrow('ENOENT');
      expect(vi.mocked(scanFiles).mock.calls.at(-1)?.[0]).toEqual([missing]);
    }
  );

  test('one pass names every file it could not read, once', async () => {
    expect((await serialScan()).skippedFiles).toEqual([
      skippedFile('lib/labels.ts'),
      path.join(skippedDir, 'broken.tsx'),
      skippedFile('lib/names.ts'),
    ]);
  });
});
