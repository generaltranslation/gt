import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { Updates } from 'generaltranslation';
import { createUpdates } from '../../../translation/parse.js';
import { resetScan, scanFiles } from '../../../react/parse/scanFiles.js';
import { GT_LIBRARIES_UPSTREAM, Libraries } from '../../../types/libraries.js';
import type { TranslateFlags } from '../../../types/index.js';
import type {
  ParsingConfigOptions,
  ResolvedGTParsingFlags,
} from '../../../types/parsing.js';
import { logger } from '../../../console/logger.js';
import {
  changedSince,
  fromPortablePath,
  toPortablePath,
  writtenAfter,
} from '../cacheInputs.js';
import {
  resolveExtractionCacheOptions,
  type ExtractionCacheOptions,
  type SourceContentLoader,
} from '../extractionCache.js';

const scanned: string[] = [];
/** Runs around the scan of each file, as an editor saving files during a run would. */
const scanHooks: {
  before?: (file: string) => void;
  after?: (file: string) => void;
} = {};
vi.mock('../../../react/parse/scanFiles.js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../../react/parse/scanFiles.js')>();
  return {
    ...actual,
    scanFiles: vi.fn(async (files: readonly string[], context) => {
      scanned.push(...files);
      for (const file of files) scanHooks.before?.(file);
      const result = await actual.scanFiles(files, context);
      for (const file of files) scanHooks.after?.(file);
      return result;
    }),
  };
});

const parsingOptions: ParsingConfigOptions = { conditionNames: [] };
const parsingFlags = {
  autoderive: false,
  includeSourceCodeContext: false,
  enableAutoJsxInjection: false,
} as ResolvedGTParsingFlags;
const SRC = ['src/**/*.{ts,tsx}'];

const tsconfig = (paths: Record<string, string[]> = {}) =>
  JSON.stringify({
    compilerOptions: {
      strict: true,
      jsx: 'preserve',
      paths: { 'gt-*': ['./gt.d.ts'], '@/*': ['./src/*'], ...paths },
    },
    include: ['src', 'gt.d.ts'],
  });

const page = (body: string, imports = '') =>
  `import { T, Derive, useGT, derive, msg } from 'gt-next';\n${imports}\nexport function Page() {\n  const t = useGT();\n  ${body}\n}\n`;

/** A few dozen files covering what extraction reads within and across files. */
const fixture: Record<string, string> = {
  // Importing the real workspace here makes unrelated builds part of the fixture's file-set key.
  'gt.d.ts': `export type GT = (strings: TemplateStringsArray, ...values: unknown[]) => string;
export declare function useGT(): GT;
export declare function getGT(): Promise<GT>;
export declare function T(props: Record<string, unknown>): unknown;
export declare function Derive(props: Record<string, unknown>): unknown;
export declare function derive(value: unknown): string;
export declare const msg: GT;
`,
  'tsconfig.json': tsconfig(),
  'src/types.ts': "export type Role = 'admin' | 'member';\n",
  'src/derivePage.tsx': `import { useGT, derive } from 'gt-next';\nimport type { Role } from './types';\nexport function P({ role }: { role: Role }) {\n  const t = useGT();\n  return t\`Signed in as \${derive(role)}\`;\n}\n`,
  'src/helper.ts': `import type { GT } from 'gt-next';\nexport function greet(t: GT, name: string) {\n  return t\`Hello, \${{ name }}!\`;\n}\n`,
  'src/callerA.tsx': page(
    "return greet(t, 'a');",
    "import { greet } from './helper';"
  ),
  'src/callerC.tsx': page(
    "return greet(t, 'c');",
    "import { greet } from './helper';"
  ),
  'src/labels.ts':
    "export function getSubject(kind: string) {\n  return kind === 'a' ? 'the boy' : 'the girl';\n}\n",
  'src/tPage.tsx': page(
    "return <T>Hello <Derive>{getSubject('a')}</Derive>, welcome.</T>;",
    "import { getSubject } from '@/labels';"
  ),
  'src/ids1.tsx': page('return <T id="greeting">Hello there</T>;'),
  'src/ids2.tsx': page('return <T id="greeting">Hello there</T>;'),
  'src/review.tsx': page(
    'return [<T requiresReview>Check this</T>, <T requiresReview={false}>No check</T>, t({ context: \'button\', maxChars: 10 })`Save`, <T context="menu" maxChars={12}>Open</T>];'
  ),
  'src/warn.tsx': page(
    'return t`Value ${anything}`;',
    'declare const anything: any;'
  ),
  'src/bad.tsx': page(
    'return <T>{someVar}</T>;',
    'declare const someVar: string;'
  ),
  'src/plain.ts': 'export const answer = 42;\n',
  'src/a-same.tsx': page('return <T><b>Bold</b> text</T>;'),
  'src/z-same.tsx': page('return <T><i>Bold</i> text</T>;'),
  'src/msg.ts':
    "import { msg } from 'gt-next';\nexport const m = msg`Registered message`;\n",
  ...Object.fromEntries(
    Array.from({ length: 16 }, (_, index) => [
      `src/pages/p${String(index).padStart(2, '0')}.tsx`,
      page(`return [<T>Page ${index}</T>, t\`Title ${index}\`];`),
    ])
  ),
};

let projectDir: string;
const initialCwd = process.cwd();

function write(file: string, code: string) {
  const target = path.join(projectDir, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, code);
}

beforeAll(() => {
  projectDir = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'gt-extraction-cache-'))
  );
  for (const [file, code] of Object.entries(fixture)) write(file, code);
  process.chdir(projectDir);
});

afterAll(() => {
  process.chdir(initialCwd);
  fs.rmSync(projectDir, { recursive: true, force: true });
});

beforeEach(() => {
  scanned.length = 0;
});

const lockPath = () => path.join(projectDir, 'gt-lock.json');

/** What a GT project serves for the source GTJSON a run uploaded. */
function servedContent(updates: Updates): SourceContentLoader {
  const content = JSON.parse(
    JSON.stringify(
      Object.fromEntries(
        updates.map((update) => [update.metadata.hash, update.source])
      )
    )
  ) as Record<string, unknown>;
  return async () => content;
}

async function run({
  cache,
  validate = false,
  flags = parsingFlags,
}: {
  cache?: ExtractionCacheOptions;
  validate?: boolean;
  flags?: ResolvedGTParsingFlags;
}) {
  scanned.length = 0;
  const skippedFiles: string[] = [];
  const updates = await createUpdates(
    { ignoreErrors: true } as TranslateFlags,
    SRC,
    undefined,
    Libraries.GT_NEXT,
    validate,
    flags,
    parsingOptions,
    skippedFiles,
    cache
  );
  updates.saveExtractionCache();
  const result = {
    ...updates,
    skippedFiles: [
      ...new Set(
        skippedFiles.map((file) =>
          path.relative(process.cwd(), file).split(path.sep).join('/')
        )
      ),
    ].sort(),
  };
  const files = [
    ...new Set(
      scanned.map((file) =>
        path.relative(process.cwd(), file).split(path.sep).join('/')
      )
    ),
  ].sort();
  return { result, scanned: files };
}

/** Runs `body` with a new project of `files` as the working directory. */
async function inProject(
  files: Record<string, string>,
  body: (dir: string) => Promise<void>
) {
  const dir = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'gt-extraction-cache-'))
  );
  const previousCwd = process.cwd();
  for (const [file, code] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), code);
  }
  process.chdir(dir);
  try {
    await body(dir);
  } finally {
    process.chdir(previousCwd);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** A cold run, then two warm runs (the first writes the cache, the second reads it), all compared. */
async function expectCachedEqualsCold(
  edit?: () => void,
  options: { validate?: boolean } = {}
) {
  const first = await run({ ...options, cache: { write: true } });
  edit?.();
  const cold = await run(options);
  const warm = await run({
    ...options,
    cache: {
      write: true,
      loadSourceContent: servedContent(first.result.updates),
    },
  });
  expect(normalize(warm.result)).toEqual(normalize(cold.result));
  return { cold, warm };
}

/** A small project whose files call a helper in another file. */
const helperProject = (helper: string) => ({
  'gt.d.ts': fixture['gt.d.ts']!,
  'tsconfig.json': tsconfig(),
  'src/helper.ts': helper,
  'src/callerA.tsx': fixture['src/callerA.tsx']!,
  'src/callerC.tsx': fixture['src/callerC.tsx']!,
});

/** The files a warm run reads with the parser: those that name a GT package. */
const parsedFiles = (files: string[]) =>
  files.filter((file) =>
    fs.readFileSync(path.join(projectDir, file), 'utf8').includes('gt-next')
  );

/** Everything a run gives, in a form two runs compare by. */
function normalize(result: Awaited<ReturnType<typeof run>>['result']) {
  return JSON.parse(
    JSON.stringify({
      skippedFiles: result.skippedFiles,
      updates: result.updates,
      byHash: [...result.updates].sort((a, b) =>
        String(a.metadata.hash).localeCompare(String(b.metadata.hash))
      ),
      errors: result.errors,
      warnings: result.warnings,
    })
  );
}

describe('extraction cache', () => {
  let previous: Updates = [];

  function runCached(updates: Updates, flags = parsingFlags) {
    return run({
      flags,
      cache: { write: true, loadSourceContent: servedContent(updates) },
    });
  }

  /** Runs warm and cold over the project as it is now and compares them. */
  async function expectWarmEqualsCold(expectedScans: string[]) {
    const cold = await run({});
    const warm = await runCached(previous);
    previous = warm.result.updates;
    expect(normalize(warm.result)).toEqual(normalize(cold.result));
    expect(warm.scanned).toEqual([...expectedScans].sort());
    return warm;
  }

  let uncached: Awaited<ReturnType<typeof run>>['result'];

  it('a run without the cache writes no lock', async () => {
    uncached = (await run({})).result;
    expect(uncached.errors.length).toBeGreaterThan(0);
    expect(uncached.warnings.length).toBeGreaterThan(0);
    expect(fs.existsSync(lockPath())).toBe(false);
  });

  it('a first run scans every file and matches a run without the cache', async () => {
    const first = await run({ cache: { write: true } });
    expect(normalize(first.result)).toEqual(normalize(uncached));
    expect(first.scanned).toContain('src/callerC.tsx');
    previous = first.result.updates;
    const lock = JSON.parse(fs.readFileSync(lockPath(), 'utf8'));
    expect(lock.extractionCache.version).toBe(2);
    expect(lock.extractionCache.files['src/bad.tsx']).toBeUndefined();
    expect(lock.extractionCache.files['src/plain.ts']).toBeUndefined();
    // callerC reads the helper through callerA's memoized read.
    for (const caller of ['src/callerA.tsx', 'src/callerC.tsx']) {
      expect(lock.extractionCache.files[caller].reads).toEqual([
        'src/helper.ts',
      ]);
    }
  });

  /**
   * Files scanned on every run: one with an error, and one whose <T> has the
   * hash of an earlier file's with other tags, whose source is never served.
   */
  const alwaysScanned = () => [
    'src/bad.tsx',
    ...(fs.existsSync(path.join(projectDir, 'src/a-same.tsx'))
      ? ['src/z-same.tsx']
      : []),
  ];

  /** Files whose result depends on other files, which a run rescans after a file is added or deleted. */
  const crossFileRoots = () =>
    [
      'src/callerA.tsx',
      'src/callerC.tsx',
      'src/derivePage.tsx',
      'src/tPage.tsx',
      'src/warn.tsx',
    ].filter((file) => fs.existsSync(path.join(projectDir, file)));

  it.each<[string, () => void, string[], boolean?]>([
    ['nothing changed', () => {}, []],
    [
      'a helper file changed',
      () =>
        write(
          'src/helper.ts',
          fixture['src/helper.ts']!.replace('Hello', 'Welcome')
        ),
      ['src/helper.ts', 'src/callerA.tsx', 'src/callerC.tsx'],
    ],
    [
      'a root changed',
      () => write('src/pages/p01.tsx', page('return <T>Page one</T>;')),
      ['src/pages/p01.tsx'],
    ],
    [
      'the first caller of a shared helper was deleted',
      () => fs.rmSync(path.join(projectDir, 'src/callerA.tsx')),
      [],
      true,
    ],
    [
      'a file was added',
      () => write('src/pages/p99.tsx', page('return <T>New page</T>;')),
      ['src/pages/p99.tsx'],
      true,
    ],
    [
      'a file was renamed',
      () =>
        fs.renameSync(
          path.join(projectDir, 'src/pages/p02.tsx'),
          path.join(projectDir, 'src/pages/p02-renamed.tsx')
        ),
      ['src/pages/p02-renamed.tsx'],
      true,
    ],
    [
      'a type in an imported file changed the derive() variants',
      () => write('src/types.ts', "export type Role = 'admin' | 'owner';\n"),
      ['src/derivePage.tsx'],
    ],
    [
      'the file a JSX source was served from was deleted',
      () => fs.rmSync(path.join(projectDir, 'src/a-same.tsx')),
      ['src/z-same.tsx'],
      true,
    ],
    [
      'a new file duplicates an id',
      () =>
        write('src/dup.tsx', page('return <T id="greeting">Different</T>;')),
      ['src/dup.tsx'],
      true,
    ],
    [
      // The duplicates were left out of the served content.
      'the duplicate id was removed',
      () => fs.rmSync(path.join(projectDir, 'src/dup.tsx')),
      ['src/ids1.tsx', 'src/ids2.tsx'],
      true,
    ],
  ])(
    'when %s, a warm run equals a cold run',
    async (_name, edit, scans, changesFiles) => {
      edit();
      await expectWarmEqualsCold([
        ...new Set([
          ...scans,
          ...alwaysScanned(),
          ...(changesFiles ? crossFileRoots() : []),
        ]),
      ]);
    }
  );

  it('rescans only the files that read other files when tsconfig paths change', async () => {
    write('tsconfig.json', tsconfig({ '~/*': ['./src/*'] }));
    await expectWarmEqualsCold([...alwaysScanned(), ...crossFileRoots()]);
  });

  const twoPages = {
    'gt.d.ts': fixture['gt.d.ts']!,
    'tsconfig.json': tsconfig(),
    'src/a.tsx': fixture['src/pages/p03.tsx']!,
    'src/b.tsx': fixture['src/pages/p04.tsx']!,
  };

  it('rescans everything when the parsing flags change', async () => {
    await inProject(twoPages, async () => {
      const first = await run({ cache: { write: true } });
      const flags = { ...parsingFlags, autoderive: true };
      const cold = await run({ flags });
      const changed = await runCached(first.result.updates, flags);
      expect(changed.scanned).toEqual(['src/a.tsx', 'src/b.tsx']);
      expect(normalize(changed.result)).toEqual(normalize(cold.result));
      const unchanged = await runCached(changed.result.updates, flags);
      expect(unchanged.scanned).toEqual([]);
      expect(normalize(unchanged.result)).toEqual(normalize(cold.result));
      const restored = await runCached(unchanged.result.updates);
      expect(restored.scanned).toEqual(changed.scanned);
      expect(normalize(restored.result)).toEqual(normalize(first.result));
    });
  });

  it('scans the roots whose entries the served content lacks', async () => {
    await inProject(twoPages, async () => {
      const first = await run({ cache: { write: true } });
      const served = first.result.updates.filter((update) =>
        update.metadata.filePaths?.includes('src/b.tsx')
      );
      const warm = await runCached(served);
      expect(warm.scanned).toEqual(['src/a.tsx']);
      expect(normalize(warm.result)).toEqual(normalize(first.result));
    });
  });

  it('asks for the branch head when the recorded version lacks entries', async () => {
    const versions: (string | undefined)[] = [];
    const served = servedContent(previous);
    write('src/pages/p04.tsx', page('return <T>Page four</T>;'));
    await run({ cache: { write: true, loadSourceContent: served } });
    const cold = await run({});
    const warm = await run({
      cache: {
        write: true,
        loadSourceContent: async (versionId) => {
          versions.push(versionId);
          return versionId ? {} : served(undefined);
        },
      },
    });
    expect(versions).toEqual([
      JSON.parse(fs.readFileSync(lockPath(), 'utf8')).extractionCache
        .sourceVersionId,
      undefined,
    ]);
    expect(normalize(warm.result)).toEqual(normalize(cold.result));
    expect(warm.scanned).toEqual([...alwaysScanned(), 'src/pages/p04.tsx']);
    previous = warm.result.updates;
  });

  it('scans every root with entries when no content can be loaded', async () => {
    const loader = vi.fn(async () => undefined);
    const { files } = JSON.parse(fs.readFileSync(lockPath(), 'utf8'))
      .extractionCache as { files: Record<string, { entries?: unknown[] }> };
    const cold = await run({});
    const warm = await run({
      cache: { write: true, loadSourceContent: loader },
    });
    expect(normalize(warm.result)).toEqual(normalize(cold.result));
    expect(warm.scanned).toEqual(
      parsedFiles(cold.scanned).filter(
        (file) => files[file]?.entries?.length !== 0
      )
    );
    expect(loader).toHaveBeenCalledTimes(2);
    previous = warm.result.updates;
  });

  it('validates offline with the same results as without the cache, and writes nothing on errors', async () => {
    await run({
      cache: { write: true, loadSourceContent: servedContent(previous) },
    });
    const lock = fs.readFileSync(lockPath(), 'utf8');
    const cold = await run({ validate: true });
    const warm = await run({ validate: true, cache: { write: true } });
    expect(warm.result.errors).toEqual(cold.result.errors);
    expect(warm.result.warnings).toEqual(cold.result.warnings);
    expect(warm.result.updates.length).toBe(cold.result.updates.length);
    expect(
      warm.result.updates.map((update) => [
        update.metadata.hash,
        update.metadata.id,
      ])
    ).toEqual(
      cold.result.updates.map((update) => [
        update.metadata.hash,
        update.metadata.id,
      ])
    );
    // A record written by translate with a skipped-message warning is an error in validate.
    expect(warm.scanned).toEqual(['src/bad.tsx', 'src/warn.tsx']);
    expect(fs.readFileSync(lockPath(), 'utf8')).toBe(lock);
  });

  it('neither reads nor writes the cache without its options', async () => {
    const lock = fs.readFileSync(lockPath(), 'utf8');
    const result = await run({});
    expect(result.scanned).toContain('src/pages/p00.tsx');
    expect(fs.readFileSync(lockPath(), 'utf8')).toBe(lock);
  });

  it('is on only with --extraction-cache and writes nothing under --dry-run', () => {
    const settings = {
      projectId: 'p',
      apiKey: 'k',
      baseUrl: 'https://api.example',
      requiresReview: true,
    } as unknown as Parameters<typeof resolveExtractionCacheOptions>[1];
    expect(
      resolveExtractionCacheOptions({ dryRun: false }, settings, true)
    ).toBeUndefined();
    expect(
      resolveExtractionCacheOptions(
        { extractionCache: true, dryRun: false },
        settings,
        true
      )
    ).toEqual({
      write: true,
      requiresReview: true,
      loadSourceContent: expect.any(Function),
    });
    expect(
      resolveExtractionCacheOptions(
        { extractionCache: true, check: true },
        settings,
        false
      )
    ).toEqual({ write: false, requiresReview: true });
    expect(
      resolveExtractionCacheOptions(
        { extractionCache: true, dryRun: true },
        settings,
        true,
        'en.json'
      )
    ).toEqual({
      write: false,
      requiresReview: true,
      translationFile: 'en.json',
    });
  });

  it('is off when the code around each message is extracted', async () => {
    const lock = fs.readFileSync(lockPath(), 'utf8');
    const flags = { ...parsingFlags, includeSourceCodeContext: true };
    const all = parsedFiles((await run({ flags })).scanned);
    const warm = await run({ flags, cache: { write: true } });
    expect(parsedFiles(warm.scanned)).toEqual(all);
    expect(fs.readFileSync(lockPath(), 'utf8')).toBe(lock);
  });
});

describe('scanFiles with isolated files', () => {
  /** A scan result without the random ids of derive groups. */
  const comparable = (result: Awaited<ReturnType<typeof scanFiles>>) =>
    JSON.parse(
      JSON.stringify(result, (key, value) =>
        key === 'staticId' ? undefined : value
      )
    );
  const context = {
    pkg: Libraries.GT_NEXT,
    messageLibraries: GT_LIBRARIES_UPSTREAM[Libraries.GT_NEXT],
    validate: false,
    parsingFlags,
    parsingOptions,
  };

  it('gives each file the result it has when scanned alone', async () => {
    write('src/callerA.tsx', fixture['src/callerA.tsx']!);
    const callerA = path.join(projectDir, 'src/callerA.tsx');
    const callerC = path.join(projectDir, 'src/callerC.tsx');
    const isolated = { ...context, isolated: true };

    resetScan();
    const alone = await scanFiles([callerC], isolated);
    expect(alone.updates.length).toBe(1);
    expect(alone.crossFile).toBe(true);

    resetScan();
    await scanFiles([callerA], isolated);
    expect(comparable(await scanFiles([callerC], isolated))).toEqual(
      comparable(alone)
    );

    // Without isolation a thread reports a followed helper at its first caller only.
    resetScan();
    await scanFiles([callerA], context);
    expect((await scanFiles([callerC], context)).updates).toEqual([]);
  });
});

describe('extraction with and without the cache', () => {
  it('reads an imported callback table again when it changes', async () => {
    const table = (label: string) =>
      `import type { GT } from 'gt-next';\nexport const labels = { a: (t: GT) => t\`${label}\`, b: (t: GT) => t\`B\` };\n`;
    await inProject(
      {
        'gt.d.ts': fixture['gt.d.ts']!,
        'tsconfig.json': tsconfig(),
        'src/labels.ts': table('Old'),
        'src/View.tsx': page(
          'return labels.a(t);',
          "import { labels } from './labels';"
        ),
      },
      async (dir) => {
        const { warm } = await expectCachedEqualsCold(() =>
          fs.writeFileSync(path.join(dir, 'src/labels.ts'), table('New'))
        );
        expect(warm.result.warnings).toEqual([]);
        expect(warm.result.updates.map(({ source }) => source)).toEqual([
          'New',
        ]);
      }
    );
  });

  it.each([false, true])(
    'keeps callback table hashes with reversed callers: %s',
    async (reverse) => {
      const calls = [
        'labels[kind](t)',
        "render('c', t)",
        'columns.map((column) => column.label(t))',
      ];
      if (reverse) calls.reverse();
      await inProject(
        {
          'gt.d.ts': fixture['gt.d.ts']!,
          'tsconfig.json': tsconfig(),
          'src/View.tsx': page(
            `return [${calls.join(', ')}];`,
            `import type { GT } from 'gt-next';
        declare const kind: 'a' | 'b';
        const labels = { a: (t: GT) => t\`A\`, b: (t: GT) => t\`B\`, c: (t: GT) => t\`C\` };
        const columns = [{ label: (t: GT) => t\`Name\` }];
        function render(key: keyof typeof labels, t: GT) { return labels[key](t); }`
          ),
        },
        async () => {
          const { warm } = await expectCachedEqualsCold();
          expect(warm.scanned).toEqual([]);
          expect(warm.result.warnings).toEqual([]);
          expect(
            warm.result.updates
              .map(({ metadata, source }) => [source, metadata.context])
              .sort((a, b) =>
                JSON.stringify(a).localeCompare(JSON.stringify(b))
              )
          ).toEqual([
            ['A', undefined],
            ['B', undefined],
            ['C', undefined],
            ['Name', undefined],
          ]);
        }
      );
    }
  );

  it.each([false, true])(
    'keeps local helper hashes with reversed callers: %s',
    async (reverse) => {
      const calls = ['header({ t })', 'useLabel(t => t`Rendered`)'];
      if (reverse) calls.reverse();
      await inProject(
        {
          'gt.d.ts': fixture['gt.d.ts']!,
          'tsconfig.json': tsconfig(),
          'src/View.tsx': page(
            `return [${calls.join(', ')}];`,
            `import type { GT } from 'gt-next';
        function header({ t }: { t: GT }) { return t\`Header\`; }
        function useLabel(render: (t: GT) => string) { const t = useGT(); return render(t); }`
          ),
        },
        async () => {
          const { warm } = await expectCachedEqualsCold();
          expect(warm.scanned).toEqual([]);
          expect(warm.result.warnings).toEqual([]);
          expect(
            Object.fromEntries(
              warm.result.updates.map(({ metadata, source }) => [
                metadata.hash,
                source,
              ])
            )
          ).toEqual({
            '9db33b41d0c1c895': 'Header',
            d3c41bad582c2260: 'Rendered',
          });
        }
      );
    }
  );

  it.each([
    [Libraries.GT_NODE, Libraries.GT_NODE, undefined],
    [Libraries.GT_VUE, Libraries.GT_SVELTE, ['src/**/*']],
  ] as const)(
    'scans %s and Svelte together once',
    async (library, primary, patterns) => {
      await inProject(
        {
          'package.json': JSON.stringify({
            dependencies: { [library]: '*', 'gt-svelte': '*' },
          }),
          'src/messages.ts': `import { msg } from '${library}';
import { t } from 'gt-svelte/spa';
export const labels = [msg\`Primary\`, t\`Module\`];`,
          'src/Page.svelte': `<script>import { useGT } from 'gt-svelte'; const t = useGT();</script>
<p>{t\`Module\`} {t\`Component\`}</p>`,
        },
        async (dir) => {
          const result = await createUpdates(
            {} as TranslateFlags,
            patterns && [...patterns],
            undefined,
            primary,
            true,
            parsingFlags,
            parsingOptions
          );
          expect(result.errors).toEqual([]);
          expect(result.updates.map(({ source }) => source)).toEqual([
            'Primary',
            'Module',
            'Component',
          ]);
          expect(result.updates[1]?.metadata.filePaths).toEqual([
            path.join('src', 'messages.ts'),
            path.join('src', 'Page.svelte'),
          ]);
          expect(scanned).toEqual([path.join(dir, 'src/messages.ts')]);
        }
      );
    }
  );

  it.each([
    ['gt-vue', 'dependencies'],
    ['gt-svelte', 'devDependencies'],
  ])(
    'rescans a mixed module when %s joins a Next project',
    async (library, field) => {
      await inProject(
        {
          'src/messages.ts': `import { msg } from 'gt-next';
import { t } from '${library}/spa';
export const labels = [msg\`Next\`, t\`Added\`];`,
        },
        async (dir) => {
          const first = await run({ cache: { write: true } });
          expect(first.result.updates.map(({ source }) => source)).toEqual([
            'Next',
          ]);
          fs.writeFileSync(
            path.join(dir, 'package.json'),
            JSON.stringify({ [field]: { [library]: '*' } })
          );
          const mixed = await run({
            cache: {
              write: true,
              loadSourceContent: servedContent(first.result.updates),
            },
          });
          expect(mixed.scanned).toEqual(['src/messages.ts']);
          expect(mixed.result.updates.map(({ source }) => source)).toEqual([
            'Next',
            'Added',
          ]);
        }
      );
    }
  );

  const derivePage = (text: string) =>
    page(
      `return <T>${text} <Derive>{label()}</Derive></T>;`,
      "import { label } from './labels';"
    );
  const stringPage = (text: string) =>
    page(
      `return t\`${text} \${derive(label())}\`;`,
      "import { label } from './labels';"
    );

  it.each([
    [
      'a derive function that is not an arrow function',
      "export const label = function () {\n  return 'Hi';\n};\n",
      derivePage,
    ],
    [
      'a derive function in a file that does not parse',
      'export const label = (',
      derivePage,
    ],
    [
      'a derived string function in a file that does not parse',
      'export const label = (',
      stringPage,
    ],
  ])(
    'gives the same result for two callers of %s',
    async (_name, labels, caller) => {
      await inProject(
        {
          'gt.d.ts': fixture['gt.d.ts']!,
          'tsconfig.json': tsconfig(),
          'src/labels.ts': labels,
          'src/a.tsx': caller('Hello'),
          'src/b.tsx': caller('Welcome'),
        },
        async () => {
          const off = await run({});
          const on = await run({ cache: { write: true } });
          expect(normalize(on.result)).toEqual(normalize(off.result));
          const warm = await run({ cache: { write: true } });
          expect(normalize(warm.result)).toEqual(normalize(off.result));
        }
      );
    }
  );
});

describe('a derive function whose JSX has an unwrapped expression', () => {
  it('is an error for each caller', async () => {
    const caller = (text: string) =>
      page(
        `return <T>${text} <Derive>{label()}</Derive></T>;`,
        "import { label } from './labels';"
      );
    await inProject(
      {
        'gt.d.ts': fixture['gt.d.ts']!,
        'tsconfig.json': tsconfig(),
        'src/labels.tsx':
          'declare const dynamic: string;\nexport const label = () => <strong>{dynamic}</strong>;\n',
        'src/a.tsx': caller('Hello'),
        'src/b.tsx': caller('Welcome'),
      },
      async () => {
        const { cold } = await expectCachedEqualsCold(() =>
          fs.rmSync('src/a.tsx')
        );
        expect(cold.result.errors).toHaveLength(1);
      }
    );
  });
});

describe('two derive functions from one file in a message', () => {
  it('give the same result whichever file is scanned first', async () => {
    const imports = "import { first, second } from './labels';";
    await inProject(
      {
        'gt.d.ts': fixture['gt.d.ts']!,
        'tsconfig.json': tsconfig(),
        'src/labels.ts':
          "export const first = () => 'one';\nexport const second = () => 'two';\n",
        'src/a.tsx': page(
          'return <T>A <Derive>{second()}</Derive></T>;',
          imports
        ),
        'src/b.tsx': page(
          'return <T>B <Derive>{first()}</Derive> <Derive>{second()}</Derive></T>;',
          imports
        ),
      },
      async () => {
        const { warm } = await expectCachedEqualsCold(() =>
          fs.appendFileSync('src/b.tsx', '\n')
        );
        expect(warm.scanned).toEqual(['src/b.tsx']);
        expect(warm.result.warnings).toEqual([]);
      }
    );
  });
});

describe('a helper behind a re-export that does not parse', () => {
  it('is named as skipped by each caller', async () => {
    const caller = (name: string) =>
      page(`return greet(t, '${name}');`, "import { greet } from './lib';");
    await inProject(
      {
        'gt.d.ts': fixture['gt.d.ts']!,
        'tsconfig.json': tsconfig(),
        'src/lib/index.ts':
          "export * from './broken';\nexport * from './helper';\n",
        'src/lib/broken.ts': 'export const = ;\n',
        'src/lib/helper.ts': fixture['src/helper.ts']!,
        'src/callerA.tsx': caller('a'),
        'src/callerC.tsx': caller('c'),
      },
      async () => {
        const off = await run({});
        expect(off.result.skippedFiles).toEqual(['src/lib/broken.ts']);
        const { warm } = await expectCachedEqualsCold(() =>
          fs.rmSync('src/callerA.tsx')
        );
        expect(warm.result.skippedFiles).toEqual(['src/lib/broken.ts']);
      }
    );
  });
});

describe('a file edited during extraction', () => {
  afterEach(() => {
    delete scanHooks.before;
  });

  it.each([
    ['a file', 'src/callerA.tsx'],
    ['a helper it reads', 'lib/helper.ts'],
  ])(
    'saves nothing for %s changed between hashing and scanning',
    async (_name, edited) => {
      const project = {
        ...helperProject(fixture['src/helper.ts']!),
        'lib/helper.ts': fixture['src/helper.ts']!,
        'src/callerA.tsx': page(
          "return greet(t, 'a');",
          "import { greet } from '../lib/helper';"
        ),
      };
      await inProject(project, async () => {
        const original = fs.readFileSync(edited, 'utf8');
        scanHooks.before = (file) => {
          if (!file.endsWith('callerA.tsx')) return;
          fs.writeFileSync(
            edited,
            original
              .replace("greet(t, 'a')", "[greet(t, 'a'), t`Extra`]")
              .replace('Hello', 'Hey')
          );
        };
        const first = await run({ cache: { write: true } });
        delete scanHooks.before;
        fs.writeFileSync(edited, original);

        const cold = await run({});
        const served = [...first.result.updates, ...cold.result.updates];
        const warm = await run({
          cache: { write: true, loadSourceContent: servedContent(served) },
        });
        expect(normalize(warm.result)).toEqual(normalize(cold.result));
      });
    }
  );
});

describe('the imports a cached file depends on', () => {
  const caller = (specifier: string, name: string) =>
    page(`return greet(t, '${name}');`, `import { greet } from ${specifier};`);
  const welcome = fixture['src/helper.ts']!.replace('Hello', 'Welcome');

  it.each([
    ['a comment', "/* the helper */ './helper'"],
    ['an escape', "'./hel\\u0070er'"],
  ])('include one whose specifier has %s', async (_name, specifier) => {
    await inProject(
      {
        ...helperProject(fixture['src/helper.ts']!),
        'src/callerA.tsx': caller(specifier, 'a'),
      },
      async () => {
        const { warm } = await expectCachedEqualsCold(() =>
          fs.writeFileSync('src/helper.ts', welcome)
        );
        expect(warm.scanned).toContain('src/callerA.tsx');
      }
    );
  });

  it('include a file added to an earlier target of a paths alias', async () => {
    await inProject(
      {
        ...helperProject(fixture['src/helper.ts']!),
        'tsconfig.json': tsconfig({ '@lib/*': ['./one/*', './two/*'] }),
        'two/helper.ts': fixture['src/helper.ts']!,
        'src/callerA.tsx': caller("'@lib/helper'", 'a'),
      },
      async () => {
        const { warm } = await expectCachedEqualsCold(() => {
          fs.mkdirSync('one');
          fs.writeFileSync('one/helper.ts', welcome);
        });
        expect(warm.scanned).toContain('src/callerA.tsx');
      }
    );
  });
});

describe('the types a cached file reads', () => {
  const derivePage = (role: string, imports: string) =>
    fixture['src/derivePage.tsx']!.replace(
      "import type { Role } from './types';\n",
      imports
    ).replace('role: Role', `role: ${role}`);
  const tsconfigWithJs = JSON.stringify({
    ...JSON.parse(tsconfig()),
    compilerOptions: {
      ...JSON.parse(tsconfig()).compilerOptions,
      allowJs: true,
    },
  });

  it.each([
    [
      'from the file TypeScript resolves an import to',
      {
        'src/roles.ts': "export type Role = 'admin' | 'member';\n",
        'src/roles.js': 'export const roles = [];\n',
        'src/derivePage.tsx': derivePage(
          'Role',
          "import type { Role } from './roles.js';\n"
        ),
      },
      'src/roles.ts',
    ],
    [
      'from a script that declares them for every file',
      {
        'tsconfig.json': tsconfigWithJs,
        'src/globals.js': "/** @typedef {'admin' | 'member'} GlobalRole */\n",
        'src/derivePage.tsx': derivePage('GlobalRole', ''),
      },
      'src/globals.js',
    ],
    [
      'in a file that a global declaration imports',
      {
        'src/roles.ts': "export type Role = 'admin' | 'member';\n",
        'src/roles.js': 'export const roles = [];\n',
        'src/ambient.d.ts':
          "import type { Role } from './roles.js';\ndeclare global {\n  type GlobalRole = Role;\n}\n",
        'src/derivePage.tsx': derivePage('GlobalRole', ''),
      },
      'src/roles.ts',
    ],
    [
      'from a script added since',
      {
        'tsconfig.json': tsconfigWithJs,
        'src/derivePage.tsx': derivePage('GlobalRole', ''),
      },
      'src/globals.js',
    ],
    [
      'from a namespace export',
      {
        'src/shared.d.ts':
          "export as namespace Shared;\nexport type Role = 'admin' | 'member';\n",
        'src/derivePage.tsx': derivePage('Shared.Role', ''),
      },
      'src/shared.d.ts',
    ],
    [
      'in a file that a namespace export re-exports from',
      {
        'src/variants.ts': "export type Role = 'admin' | 'member';\n",
        'src/shared.d.ts':
          "export as namespace Shared;\nexport type { Role } from './variants';\n",
        'src/derivePage.tsx': derivePage('Shared.Role', ''),
      },
      'src/variants.ts',
    ],
    [
      'from a module that starts exporting a namespace',
      {
        'src/shared.d.ts': "export type Role = 'admin' | 'member';\n",
        'src/derivePage.tsx': derivePage('Shared.Role', ''),
      },
      'src/shared.d.ts',
      "export as namespace Shared;\nexport type Role = 'admin' | 'owner';\n",
    ],
    [
      'from a module that starts exporting a namespace after a comment ending in a carriage return',
      {
        'src/shared.d.ts': "export type Role = 'admin' | 'member';\n",
        'src/derivePage.tsx': derivePage('Shared.Role', ''),
      },
      'src/shared.d.ts',
      "export as // UMD\rnamespace Shared;\nexport type Role = 'admin' | 'owner';\n",
    ],
  ])('change when they change %s', async (_name, files, edited, written?) => {
    await inProject(
      {
        'gt.d.ts': fixture['gt.d.ts']!,
        'tsconfig.json': tsconfig(),
        ...files,
      },
      async () => {
        const { warm } = await expectCachedEqualsCold(() =>
          fs.writeFileSync(
            edited,
            written ??
              (fs.existsSync(edited)
                ? fs.readFileSync(edited, 'utf8').replace('member', 'owner')
                : "/** @typedef {'admin' | 'owner'} GlobalRole */\n")
          )
        );
        expect(warm.scanned).toContain('src/derivePage.tsx');
      }
    );
  });
});

describe('a file added where TypeScript or an import finds it', () => {
  const rolePage = (type: string, imports = '') =>
    fixture['src/derivePage.tsx']!.replace(
      "import type { Role } from './types';\n",
      imports
    ).replace('role: Role', `role: ${type}`);
  const withConfig = (config: Record<string, unknown>) =>
    JSON.stringify({ ...JSON.parse(tsconfig()), ...config });
  const withPaths = (paths: Record<string, string[]>) =>
    JSON.parse(tsconfig(paths)).compilerOptions;

  it.each<[string, Record<string, string>, string, string, string?]>([
    [
      'a global declaration in a dot directory the tsconfig includes',
      {
        'tsconfig.json': withConfig({
          include: ['src', 'gt.d.ts', '.next/types/**/*.ts'],
        }),
        'src/roles.d.ts': 'interface Roles {\n  admin: true;\n}\n',
        'src/derivePage.tsx': rolePage('keyof Roles'),
      },
      '.next/types/routes.d.ts',
      'interface Roles {\n  owner: true;\n}\n',
    ],
    [
      'a file beside an index in a dot directory',
      {
        'src/.generated/roles/index.ts':
          "export type Role = 'admin' | 'member';\n",
        'src/derivePage.tsx': rolePage(
          'Role',
          "import type { Role } from './.generated/roles';\n"
        ),
      },
      'src/.generated/roles.ts',
      "export type Role = 'admin' | 'owner';\n",
    ],
    [
      'an earlier target of an alias in a referenced tsconfig',
      {
        'tsconfig.json': JSON.stringify({
          files: [],
          references: [{ path: './tsconfig.app.json' }],
        }),
        'tsconfig.app.json': withConfig({
          compilerOptions: withPaths({
            '@roles': ['./primary/roles.ts', './fallback/roles.ts'],
          }),
        }),
        'fallback/roles.ts': "export type Role = 'admin' | 'member';\n",
        'src/derivePage.tsx': rolePage(
          'Role',
          "import type { Role } from '@roles';\n"
        ),
      },
      'primary/roles.ts',
      "export type Role = 'admin' | 'owner';\n",
    ],
    [
      'an earlier target of an alias outside the project',
      {
        'app/gt.d.ts': fixture['gt.d.ts']!,
        'app/tsconfig.json': tsconfig({
          '@shared/*': ['../shared/primary/*', '../shared/fallback/*'],
        }),
        'shared/fallback/roles.ts': "export type Role = 'admin' | 'member';\n",
        'app/src/derivePage.tsx': rolePage(
          'Role',
          "import type { Role } from '@shared/roles';\n"
        ),
      },
      '../shared/primary/roles.ts',
      "export type Role = 'admin' | 'owner';\n",
      'app',
    ],
    [
      'a file beside the directory of an index outside the project',
      {
        'app/gt.d.ts': fixture['gt.d.ts']!,
        'app/tsconfig.json': tsconfig(),
        'shared/roles/index.ts': "export type Role = 'admin' | 'member';\n",
        'app/src/derivePage.tsx': rolePage(
          'Role',
          "import type { Role } from '../../shared/roles';\n"
        ),
      },
      '../shared/roles.ts',
      "export type Role = 'admin' | 'owner';\n",
      'app',
    ],
    [
      'a file beside a directory import outside the project',
      {
        'app/gt.d.ts': fixture['gt.d.ts']!,
        'app/tsconfig.json': tsconfig(),
        'shared/index.ts': "export type Role = 'admin' | 'member';\n",
        'app/src/derivePage.tsx': rolePage(
          'Role',
          "import type { Role } from '../../shared';\n"
        ),
      },
      '../shared.ts',
      "export type Role = 'admin' | 'owner';\n",
      'app',
    ],
    [
      'an earlier alias target beside a nested workspace in one checkout',
      {
        '.git': 'gitdir: elsewhere\n',
        'app/pnpm-workspace.yaml': "packages:\n  - '.'\n",
        'app/gt.d.ts': fixture['gt.d.ts']!,
        'app/tsconfig.json': tsconfig({
          '@roles': ['../shared/roles.ts', './src/fallback.ts'],
        }),
        'app/src/fallback.ts': "export type Role = 'admin' | 'member';\n",
        'app/src/derivePage.tsx': rolePage(
          'Role',
          "import type { Role } from '@roles';\n"
        ),
      },
      '../shared/roles.ts',
      "export type Role = 'admin' | 'owner';\n",
      'app',
    ],
    [
      'a file beside a dot directory whose package.json names its types',
      {
        'tsconfig.json': tsconfig(),
        'src/.generated/roles/package.json': '{ "types": "./types.d.ts" }',
        'src/.generated/roles/types.d.ts':
          "export type Role = 'admin' | 'member';\n",
        'src/derivePage.tsx': rolePage(
          'Role',
          "import type { Role } from './.generated/roles';\n"
        ),
      },
      'src/.generated/roles.ts',
      "export type Role = 'admin' | 'owner';\n",
    ],
    [
      'another types file named in the package.json of a dot directory',
      {
        'tsconfig.json': tsconfig(),
        'src/.generated/roles/package.json': '{ "types": "./types.d.ts" }',
        'src/.generated/roles/types.d.ts':
          "export type Role = 'admin' | 'member';\n",
        'src/.generated/roles/next.d.ts':
          "export type Role = 'admin' | 'owner';\n",
        'src/derivePage.tsx': rolePage(
          'Role',
          "import type { Role } from './.generated/roles';\n"
        ),
      },
      'src/.generated/roles/package.json',
      '{ "types": "./next.d.ts" }',
    ],
    [
      'a global declaration in a file that was a module',
      {
        'tsconfig.json': tsconfig(),
        'src/roles.d.ts': 'interface Roles {\n  admin: true;\n}\n',
        'src/plugin.d.ts': 'export {};\n',
        'src/derivePage.tsx': rolePage('keyof Roles'),
      },
      'src/plugin.d.ts',
      'export {};\ndeclare global {\n  interface Roles {\n    owner: true;\n  }\n}\n',
    ],
    [
      'a commented global declaration in a file that was a module',
      {
        'tsconfig.json': tsconfig(),
        'src/roles.d.ts': 'interface Roles {\n  admin: true;\n}\n',
        'src/plugin.d.ts': 'export {};\n',
        'src/derivePage.tsx': rolePage('keyof Roles'),
      },
      'src/plugin.d.ts',
      'export {};\ndeclare /* shared */ global {\n  interface Roles {\n    owner: true;\n  }\n}\n',
    ],
  ])(
    'rescans a file that reads types when %s appears',
    async (_name, files, added, code, cwd) => {
      await inProject(
        {
          ...(cwd ? {} : { 'gt.d.ts': fixture['gt.d.ts']! }),
          ...files,
        },
        async () => {
          if (cwd) process.chdir(cwd);
          const { warm } = await expectCachedEqualsCold(() => {
            fs.mkdirSync(path.dirname(added), { recursive: true });
            fs.writeFileSync(added, code);
          });
          expect(warm.scanned).toEqual(['src/derivePage.tsx']);
        }
      );
    }
  );
  it.each([
    ['the run after the lock first records the import', true],
    ['the run that first finds the import', false],
  ])(
    'rescans a file whose import outside the project a file added during the scan of %s takes over',
    async (_name, recordedFirst) => {
      const rolePage = page(
        'return <T>Signed in as <Derive>{getRole()}</Derive></T>;',
        "import { getRole } from '../../shared/roles';"
      );
      await inProject(
        {
          'app/gt.d.ts': fixture['gt.d.ts']!,
          'app/tsconfig.json': tsconfig(),
          'shared/roles/index.ts':
            "export function getRole() {\n  return 'member';\n}\n",
          'app/src/derivePage.tsx': recordedFirst
            ? page('return t`Signed in`;')
            : rolePage,
        },
        async () => {
          process.chdir('app');
          if (recordedFirst) {
            await run({ validate: true, cache: { write: true } });
            fs.writeFileSync('src/derivePage.tsx', rolePage);
            await run({ validate: true, cache: { write: true } });
          }
          scanHooks.after = () =>
            fs.writeFileSync(
              '../shared/roles.ts',
              "export function getRole() {\n  return 'owner';\n}\n"
            );
          try {
            await run({ validate: true, cache: { write: true } });
          } finally {
            delete scanHooks.after;
          }

          const cold = await run({ validate: true });
          const warm = await run({ validate: true, cache: { write: true } });
          expect(normalize(warm.result)).toEqual(normalize(cold.result));
          expect(warm.scanned).toEqual(['src/derivePage.tsx']);
        }
      );
    }
  );

  it('saves the file set for an import outside the project the lock records, though its directory changed just before the run', async () => {
    const rolePage = page(
      'return <T>Signed in as <Derive>{getRole()}</Derive></T>;',
      "import { getRole } from '../../shared/roles';"
    );
    await inProject(
      {
        'app/gt.d.ts': fixture['gt.d.ts']!,
        'app/tsconfig.json': tsconfig(),
        'shared/roles/index.ts':
          "export function getRole() {\n  return 'member';\n}\n",
        'app/src/derivePage.tsx': page('return t`Signed in`;'),
      },
      async () => {
        process.chdir('app');
        await run({ validate: true, cache: { write: true } });
        fs.writeFileSync('src/derivePage.tsx', rolePage);
        await run({ validate: true, cache: { write: true } });
        fs.writeFileSync('../shared/build.stamp', '');
        fs.rmSync('../shared/build.stamp');
        await run({ validate: true, cache: { write: true } });

        const warm = await run({ validate: true, cache: { write: true } });
        expect(warm.scanned).toEqual([]);
      }
    );
  });

  it('rescans a file whose import outside the project was removed between globbing and its scan, once it is back', async () => {
    const rolePage = page(
      'return <T>Signed in as <Derive>{getRole()}</Derive></T>;',
      "import { getRole } from '../../shared/roles';"
    );
    const owner = "export function getRole() {\n  return 'owner';\n}\n";
    await inProject(
      {
        'app/gt.d.ts': fixture['gt.d.ts']!,
        'app/tsconfig.json': tsconfig(),
        'shared/roles.ts': owner,
        'shared/roles/index.ts':
          "export function getRole() {\n  return 'member';\n}\n",
        'app/src/derivePage.tsx': page('return t`Signed in`;'),
      },
      async () => {
        process.chdir('app');
        await run({ validate: true, cache: { write: true } });
        fs.writeFileSync('src/derivePage.tsx', rolePage);
        await run({ validate: true, cache: { write: true } });
        scanHooks.before = () => fs.rmSync('../shared/roles.ts');
        try {
          await run({ validate: true, cache: { write: true } });
        } finally {
          delete scanHooks.before;
        }
        fs.writeFileSync('../shared/roles.ts', owner);

        const cold = await run({ validate: true });
        const warm = await run({ validate: true, cache: { write: true } });
        expect(normalize(warm.result)).toEqual(normalize(cold.result));
        expect(warm.scanned).toEqual(['src/derivePage.tsx']);
      }
    );
  });
});

describe('a file in a directory changed since its glob', () => {
  const globbed = 1_700_000_000_126;
  it.each([
    ['in a later millisecond', globbed + 1.3, true],
    ['rounded down to 10 ms, as exFAT does', 1_700_000_000_120, true],
    ['rounded down to two seconds, as FAT does', 1_700_000_000_000, true],
    ['gone', undefined, true],
    ['in the millisecond of the glob', globbed + 0.4, false],
    ['before the glob', globbed - 3.7, false],
  ])(
    'counts as written after it when written %s',
    (_name, ctimeMs, written) => {
      expect(writtenAfter(ctimeMs, globbed)).toBe(written);
    }
  );
});

describe('a lockfile replaced during a run', () => {
  afterEach(() => {
    delete scanHooks.after;
  });

  it('keeps the file set, as gt stage does when it saves its entries before the cache', async () => {
    await inProject(
      {
        ...helperProject(fixture['src/helper.ts']!),
        'src/plain.tsx': page('return t`Plain`;'),
      },
      async () => {
        scanHooks.after = () => {
          if (!fs.existsSync('gt-lock.json')) return;
          fs.copyFileSync('gt-lock.json', 'gt-lock.json.tmp');
          fs.renameSync('gt-lock.json.tmp', 'gt-lock.json');
        };
        await run({ validate: true, cache: { write: true } });
        fs.writeFileSync('src/plain.tsx', page('return t`Edited`;'));
        const edited = await run({ validate: true, cache: { write: true } });
        expect(edited.scanned).toEqual(['src/plain.tsx']);

        const warm = await run({ validate: true, cache: { write: true } });
        expect(warm.scanned).toEqual([]);
      }
    );
  });
});

describe('a directory first globbed after the scans started', () => {
  const scansStarted = 1_700_000_000_126;
  it.each([
    ['after the scans started', scansStarted + 0.4, true],
    ['rounded down to 10 ms, as exFAT does', 1_700_000_000_120, true],
    ['rounded down to two seconds, as FAT does', 1_700_000_000_000, true],
    ['gone', undefined, true],
    ['well before the scans started', scansStarted - 500.5, false],
    [
      'on a whole second well before the scans started',
      1_699_999_990_000,
      false,
    ],
  ])('counts as changed when modified %s', (_name, mtimeMs, changed) => {
    expect(changedSince(mtimeMs, scansStarted)).toBe(changed);
  });

  it.each([
    ['a file', 'file'],
    ['a symlink', 'link'],
    ['the target of a symlink', 'target'],
  ] as const)(
    'rescans a file whose import outside the project, %s, was removed and restored during its scan',
    async (_name, removed) => {
      const linked = removed !== 'file';
      const target =
        removed === 'target'
          ? '../shared/owner.generated'
          : '../shared/roles.ts';
      const rolePage = page(
        'return <T>Signed in as <Derive>{getRole()}</Derive></T>;',
        "import { getRole } from '../../shared/roles';"
      );
      const owner = "export function getRole() {\n  return 'owner';\n}\n";
      await inProject(
        {
          'app/gt.d.ts': fixture['gt.d.ts']!,
          'app/tsconfig.json': tsconfig(),
          ...(linked
            ? { 'shared/owner.generated': owner }
            : { 'shared/roles.ts': owner }),
          'shared/roles/index.ts':
            "export function getRole() {\n  return 'member';\n}\n",
          'app/src/derivePage.tsx': page('return t`Signed in`;'),
        },
        async () => {
          const link = () =>
            fs.symlinkSync('owner.generated', '../shared/roles.ts');
          const restore = () =>
            removed === 'link' ? link() : fs.writeFileSync(target, owner);
          process.chdir('app');
          if (linked) link();
          await run({ validate: true, cache: { write: true } });
          fs.writeFileSync('src/derivePage.tsx', rolePage);
          await run({ validate: true, cache: { write: true } });
          scanHooks.before = () => fs.rmSync(target);
          scanHooks.after = () => {
            // File times come from the real clock, so the restore waits out the millisecond of the glob.
            const later = Date.now() + 2;
            while (Date.now() < later);
            restore();
          };
          try {
            await run({ validate: true, cache: { write: true } });
          } finally {
            delete scanHooks.before;
            delete scanHooks.after;
          }

          const cold = await run({ validate: true });
          const warm = await run({ validate: true, cache: { write: true } });
          expect(normalize(warm.result)).toEqual(normalize(cold.result));
          expect(warm.scanned).toEqual(['src/derivePage.tsx']);
        }
      );
    }
  );
});

describe('a paths alias of a referenced tsconfig', () => {
  it.each([
    ['from the tsconfig that declares it', { '@workspace/*': ['../../*'] }],
    ['no further than the repository', { '@up/*': ['../../../../*'] }],
  ])('is resolved %s', async (_name, paths) => {
    await inProject(
      {
        'outer/inner/repo/pnpm-workspace.yaml': "packages:\n  - 'apps/*'\n",
        'outer/inner/repo/tsconfig.json': JSON.stringify({
          files: [],
          references: [{ path: './apps/web' }],
        }),
        'outer/inner/repo/apps/web/gt.d.ts': fixture['gt.d.ts']!,
        'outer/inner/repo/apps/web/tsconfig.json': tsconfig(paths),
        'outer/inner/repo/apps/web/src/derivePage.tsx':
          fixture['src/derivePage.tsx']!,
        'outer/inner/repo/apps/web/src/types.ts':
          "export type Role = 'admin' | 'member';\n",
      },
      async (dir) => {
        process.chdir('outer/inner/repo/apps/web');
        const { warm } = await expectCachedEqualsCold(() =>
          fs.writeFileSync(path.join(dir, 'outer/unrelated.ts'), '')
        );
        expect(warm.scanned).toEqual([]);
      }
    );
  });
});

describe('a linked workspace package', () => {
  it('is read again when its source changes', async () => {
    await inProject(
      {
        'gt.d.ts': fixture['gt.d.ts']!,
        'tsconfig.json': JSON.stringify({
          ...JSON.parse(tsconfig()),
          compilerOptions: {
            ...JSON.parse(tsconfig()).compilerOptions,
            allowJs: true,
            checkJs: true,
          },
        }),
        'packages/shared-roles/package.json': JSON.stringify({
          name: 'shared-roles',
          types: './index.ts',
        }),
        'packages/shared-roles/index.ts':
          "export type Role = 'admin' | 'member';\n",
        'src/roles.js':
          "/** @typedef {import('shared-roles').Role} SharedRole */\nexport {};\n",
        'src/derivePage.tsx': fixture['src/derivePage.tsx']!.replace(
          "import type { Role } from './types';",
          "import type { SharedRole as Role } from './roles.js';"
        ),
      },
      async () => {
        fs.mkdirSync('node_modules');
        fs.symlinkSync(
          path.resolve('packages/shared-roles'),
          'node_modules/shared-roles'
        );
        const { warm } = await expectCachedEqualsCold(() =>
          fs.writeFileSync(
            'packages/shared-roles/index.ts',
            "export type Role = 'admin' | 'owner';\n"
          )
        );
        expect(warm.scanned).toEqual(['src/derivePage.tsx']);
      }
    );
  });
});

describe('extraction cache bookkeeping', () => {
  const helper = fixture['src/helper.ts']!;

  it('rescans the files that read other files when a config that a tsconfig extends, with comments, changes', async () => {
    await inProject(
      {
        ...helperProject(helper),
        'tsconfig.json': `{\n  // shared settings\n  "extends": [\n    /* the base */ "./config/shared"\n  ],\n  ${tsconfig().slice(1)}`,
        'config/shared.json': '{ "extends": "./base" }',
        'config/base.json': '{ "compilerOptions": { "strict": true } }',
      },
      async () => {
        const { warm } = await expectCachedEqualsCold(() =>
          fs.writeFileSync(
            'config/base.json',
            '{ "compilerOptions": { "strict": false } }'
          )
        );
        expect(warm.scanned).toEqual(['src/callerA.tsx', 'src/callerC.tsx']);
      }
    );
  });

  it('reads no file set and leaves the lock as it was on an unchanged run where no file reads other files', async () => {
    await inProject(
      {
        'gt.d.ts': fixture['gt.d.ts']!,
        'tsconfig.json': tsconfig(),
        'src/alone.tsx': page('return <T>Alone</T>;'),
      },
      async () => {
        await run({ validate: true, cache: { write: true } });
        const written = fs.readFileSync('gt-lock.json', 'utf8');
        expect(JSON.parse(written).extractionCache.fileSet).toBeUndefined();
        const warm = await run({ validate: true, cache: { write: true } });
        expect(warm.scanned).toEqual([]);
        expect(fs.readFileSync('gt-lock.json', 'utf8')).toBe(written);
      }
    );
  });

  it('reads the file set for a file that starts reading other files from the run after', async () => {
    await inProject(
      {
        'gt.d.ts': fixture['gt.d.ts']!,
        'tsconfig.json': tsconfig(),
        'src/alone.tsx': page('return <T>Alone</T>;'),
      },
      async () => {
        const lock = () =>
          JSON.parse(fs.readFileSync('gt-lock.json', 'utf8')).extractionCache;
        const cachedRun = async () => {
          const cold = await run({});
          const warm = await run({
            cache: {
              write: true,
              loadSourceContent: servedContent(cold.result.updates),
            },
          });
          expect(normalize(warm.result)).toEqual(normalize(cold.result));
          return warm.scanned;
        };
        await cachedRun();
        for (const [file, code] of Object.entries(helperProject(helper))) {
          if (file.startsWith('src/')) fs.writeFileSync(file, code);
        }
        expect(await cachedRun()).toEqual([
          'src/callerA.tsx',
          'src/callerC.tsx',
          'src/helper.ts',
        ]);
        expect(lock().files['src/callerA.tsx'].closure).toEqual(
          expect.any(String)
        );
        expect(lock().fileSet).toBeUndefined();
        expect(await cachedRun()).toEqual([
          'src/callerA.tsx',
          'src/callerC.tsx',
        ]);
        expect(lock().fileSet).toEqual(expect.any(String));
        expect(await cachedRun()).toEqual([]);
      }
    );
  });

  it('rescans only the files that read other files when the lockfile changes', async () => {
    await inProject(
      {
        ...helperProject(helper),
        'src/alone.tsx': page('return <T>Alone</T>;'),
        'pnpm-lock.yaml': 'lockfileVersion: 9\n',
      },
      async () => {
        const { warm } = await expectCachedEqualsCold(() =>
          fs.writeFileSync('pnpm-lock.yaml', 'lockfileVersion: 10\n')
        );
        expect(warm.scanned).toEqual(['src/callerA.tsx', 'src/callerC.tsx']);
      }
    );
  });

  it('rescans every file that derives from a function when a file it reads changes, though only the first read it', async () => {
    const derivePage = (name: string) =>
      page(
        `return <T>Hello <Derive>{getSubject('${name}')}</Derive>, welcome.</T>;`,
        "import { getSubject } from '@/labels';"
      );
    await inProject(
      {
        'gt.d.ts': fixture['gt.d.ts']!,
        'tsconfig.json': tsconfig(),
        'src/words.ts':
          "export function pick(kind: string) {\n  return kind === 'a' ? 'the boy' : 'the girl';\n}\n",
        'src/labels.ts':
          "import { pick } from './words';\nexport function getSubject(kind: string) {\n  return pick(kind);\n}\n",
        'src/first.tsx': derivePage('a'),
        'src/second.tsx': derivePage('b'),
      },
      async () => {
        const { warm } = await expectCachedEqualsCold(() =>
          fs.writeFileSync(
            'src/words.ts',
            "export function pick(kind: string) {\n  return kind === 'a' ? 'the boy' : 'the child';\n}\n"
          )
        );
        expect(warm.scanned).toEqual(['src/first.tsx', 'src/second.tsx']);
      }
    );
  });

  it('rescans every caller of a helper imported through a re-export when the helper changes', async () => {
    const caller = (name: string) =>
      page(`return greet(t, '${name}');`, "import { greet } from './lib';");
    await inProject(
      {
        'gt.d.ts': fixture['gt.d.ts']!,
        'tsconfig.json': tsconfig(),
        'src/lib/index.ts': "export { greet } from './greet';\n",
        'src/lib/greet.ts':
          "import type { GT } from 'gt-next';\nexport function greet(t: GT, name: string) {\n  return t`Before, ${{ name }}!`;\n}\n",
        'src/first.tsx': caller('a'),
        'src/second.tsx': caller('b'),
      },
      async () => {
        const { warm } = await expectCachedEqualsCold(() =>
          fs.writeFileSync(
            'src/lib/greet.ts',
            fs
              .readFileSync('src/lib/greet.ts', 'utf8')
              .replace('Before', 'After')
          )
        );
        expect(warm.scanned).toEqual([
          'src/first.tsx',
          'src/lib/greet.ts',
          'src/second.tsx',
        ]);
      }
    );
  });

  it('keeps a file that reads another file when a file it imports but does not read changes', async () => {
    await inProject(
      {
        ...helperProject(helper),
        'src/format.ts':
          'export const upper = (s: string) => s.toUpperCase();\n',
        'src/callerA.tsx': page(
          "return [greet(t, 'a'), upper('a')];",
          "import { greet } from './helper';\nimport { upper } from './format';"
        ),
      },
      async () => {
        const { warm } = await expectCachedEqualsCold(() =>
          fs.writeFileSync(
            'src/format.ts',
            'export const upper = (s: string) => s.toLowerCase();\n'
          )
        );
        expect(warm.scanned).toEqual([]);
      }
    );
  });

  it('runs as without the cache when the project cannot be globbed', async () => {
    await inProject(helperProject(helper), async () => {
      fs.mkdirSync('other/locked', { recursive: true });
      fs.chmodSync('other/locked', 0o000);
      try {
        await expectCachedEqualsCold();
      } finally {
        fs.chmodSync('other/locked', 0o755);
      }
    });
  });

  it('leaves a file uncached, silently, when its imports cannot be resolved', async () => {
    const debug = vi.spyOn(logger, 'debug');
    await inProject(helperProject(helper), async () => {
      await expectCachedEqualsCold(() =>
        fs.writeFileSync('tsconfig.json', '{ "compilerOptions": ')
      );
      const again = await run({ cache: { write: true } });
      expect(again.scanned).toEqual(['src/callerA.tsx', 'src/callerC.tsx']);
    });
    expect(debug).not.toHaveBeenCalled();
    debug.mockRestore();
  });

  it('scans, silently, when the recorded version is not served', async () => {
    const debug = vi.spyOn(logger, 'debug');
    await inProject(helperProject(helper), async () => {
      await run({ cache: { write: true } });
      const cold = await run({});
      const warm = await run({
        cache: {
          write: true,
          loadSourceContent: async () => {
            throw new Error('404 Not Found');
          },
        },
      });
      expect(normalize(warm.result)).toEqual(normalize(cold.result));
      expect(warm.scanned).toEqual(['src/callerA.tsx', 'src/callerC.tsx']);
    });
    expect(debug).not.toHaveBeenCalled();
    debug.mockRestore();
  });

  it('reports a helper that does not parse for every caller', async () => {
    await inProject(
      helperProject(
        'export function greet(t, name) {\n  return t`Hi ${{ name }`;\n'
      ),
      async () => {
        const { warm } = await expectCachedEqualsCold(() =>
          fs.rmSync('src/callerA.tsx')
        );
        expect(warm.result.skippedFiles).toEqual(['src/helper.ts']);
      }
    );
  });

  it('runs without a cache, silently, when gt-lock.json cannot be read or written', async () => {
    const debug = vi.spyOn(logger, 'debug');
    await inProject(helperProject(helper), async () => {
      fs.mkdirSync('gt-lock.json');
      const cold = await run({});
      const warm = await run({ cache: { write: true } });
      expect(normalize(warm.result)).toEqual(normalize(cold.result));
      expect(fs.statSync('gt-lock.json').isDirectory()).toBe(true);
    });
    expect(debug).not.toHaveBeenCalled();
    debug.mockRestore();
  });

  it.each<[string, unknown]>([
    ['entries that are not a list', { entries: {} }],
    ['an entry without a hash', { entries: [{ group: 0 }] }],
    ['imports that are not paths', { imports: [1] }],
    ['an unknown data format', { format: 'XML' }],
    ['no hash', { hash: undefined }],
  ])('reads a record with %s as missing', async (_name, change) => {
    await inProject(helperProject(helper), async () => {
      const { warm } = await expectCachedEqualsCold(() => {
        const lock = JSON.parse(fs.readFileSync('gt-lock.json', 'utf8'));
        Object.assign(
          lock.extractionCache.files['src/callerA.tsx'],
          change as object
        );
        fs.writeFileSync('gt-lock.json', JSON.stringify(lock));
      });
      expect(warm.scanned).toEqual(['src/callerA.tsx']);
    });
  });
});

describe('a dry run', () => {
  it('skips the cache and calls no API', async () => {
    const settings = {
      projectId: 'p',
      apiKey: 'k',
      baseUrl: 'https://api.example',
      files: { gtJson: {} },
    } as unknown as Parameters<typeof resolveExtractionCacheOptions>[1];
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('offline'));
    await inProject(helperProject(fixture['src/helper.ts']!), async () => {
      await run({ cache: { write: true } });
      const cold = await run({});
      const cache = resolveExtractionCacheOptions(
        { extractionCache: true, dryRun: true },
        settings,
        true
      );
      expect(cache).toBeUndefined();
      const dryRun = await run({ cache });
      expect(normalize(dryRun.result)).toEqual(normalize(cold.result));
    });
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRestore();
  });
});

describe('saving the cache', () => {
  it('waits until the command saves it', async () => {
    await inProject(helperProject(fixture['src/helper.ts']!), async () => {
      const result = await createUpdates(
        {} as TranslateFlags,
        SRC,
        undefined,
        Libraries.GT_NEXT,
        false,
        parsingFlags,
        parsingOptions,
        [],
        { write: true }
      );
      expect(fs.existsSync('gt-lock.json')).toBe(false);
      result.saveExtractionCache();
      expect(
        Object.keys(
          JSON.parse(fs.readFileSync('gt-lock.json', 'utf8')).extractionCache
            .files
        )
      ).toContain('src/callerA.tsx');
    });
  });
});

describe('paths in the lock', () => {
  it.each([path.posix.sep, path.win32.sep])(
    'are written with forward slashes and read back with %s',
    (sep) => {
      const file = ['src', 'two', 'helper.ts'].join(sep);
      expect(toPortablePath(file, sep)).toBe('src/two/helper.ts');
      expect(fromPortablePath('src/two/helper.ts', sep)).toBe(file);
    }
  );
});

describe('the data format in the lock', () => {
  it("is the file's most common one, with each other entry naming its own", async () => {
    await inProject(
      {
        'gt.d.ts': fixture['gt.d.ts']!,
        'tsconfig.json': tsconfig(),
        'src/mixed.tsx': page(
          'return [t`Title`, <T>First</T>, <T>Second</T>];'
        ),
      },
      async () => {
        await expectCachedEqualsCold();
        const record = JSON.parse(fs.readFileSync('gt-lock.json', 'utf8'))
          .extractionCache.files['src/mixed.tsx'];
        expect(record.format).toBe('JSX');
        expect(
          record.entries.filter((entry: unknown) => typeof entry !== 'string')
        ).toEqual([expect.objectContaining({ format: 'MESSAGE_TREE' })]);
      }
    );
  });
});

describe('the content gt generate reads from the translation file it wrote', () => {
  const project = {
    'gt.d.ts': fixture['gt.d.ts']!,
    'tsconfig.json': tsconfig(),
    'src/context.tsx': page(
      "return t({ context: 'button', maxChars: 10 })`Save`;"
    ),
    'src/variables.tsx': page(
      'return t`Hello, ${{ name }}!`;',
      'declare const name: string;'
    ),
    'src/jsx.tsx': page('return <T>Click <b>here</b> now</T>;'),
    'src/review.tsx': page('return <T requiresReview>Check this</T>;'),
    'src/msg.ts': fixture['src/msg.ts']!,
  };
  const sourceFiles = Object.keys(project).filter((file) =>
    file.startsWith('src/')
  );

  /** A run of `gt generate`, which writes its updates to en.json, and the text it writes. */
  async function generate(cache?: ExtractionCacheOptions) {
    const { result, scanned } = await run({ cache });
    const text = JSON.stringify(
      Object.fromEntries(
        result.updates.map((update) => [update.metadata.hash, update.source])
      ),
      null,
      2
    );
    return { result, scanned, text };
  }

  /** A cold run, then a run that writes the cache and en.json, then `edit`, then a warm run. */
  async function expectWarmGenerate(
    edit: (translationFile: string) => void,
    expectedScans: string[]
  ) {
    const translationFile = path.resolve('en.json');
    const cache = { write: true, translationFile };
    const cold = await generate();
    const first = await generate(cache);
    expect(first.text).toBe(cold.text);
    fs.writeFileSync(translationFile, first.text);
    edit(translationFile);
    const warm = await generate(cache);
    expect(warm.scanned).toEqual([...expectedScans].sort());
    expect(warm.text).toBe(cold.text);
    expect(normalize(warm.result)).toEqual(normalize(cold.result));
  }

  const hashesOf = (file: string): string[] =>
    JSON.parse(fs.readFileSync('gt-lock.json', 'utf8')).extractionCache.files[
      file
    ].entries.map((entry: string | { hash: string }) =>
      typeof entry === 'string' ? entry : entry.hash
    );

  /** Rewrites the en.json values of the entries of `file`. */
  const editEntries =
    (file: string, change: (value: unknown) => unknown) =>
    (translationFile: string) => {
      const saved = JSON.parse(fs.readFileSync(translationFile, 'utf8'));
      for (const hash of hashesOf(file)) {
        const value = change(saved[hash]);
        if (value === undefined) delete saved[hash];
        else saved[hash] = value;
      }
      fs.writeFileSync(translationFile, JSON.stringify(saved));
    };

  /** Changes the first text in a value, which its hash covers. */
  const changeText = (value: unknown): unknown => {
    let changed = false;
    return JSON.parse(JSON.stringify(value), (_key, item) => {
      if (typeof item !== 'string' || changed || /^[a-z]$/.test(item)) {
        return item;
      }
      changed = true;
      return `${item} edited`;
    });
  };

  it('rescans nothing and writes what a run without the cache writes', async () => {
    await inProject(project, () => expectWarmGenerate(() => {}, []));
  });

  it.each<[string, string, (value: unknown) => unknown]>([
    ['a message with context', 'src/context.tsx', changeText],
    ['a message with variables', 'src/variables.tsx', changeText],
    ['JSX', 'src/jsx.tsx', changeText],
    [
      'a JSX tag, which the hash does not cover',
      'src/jsx.tsx',
      (value) =>
        JSON.parse(JSON.stringify(value).replace('"t":"b"', '"t":"i"')),
    ],
    ['JSX that requires review', 'src/review.tsx', changeText],
    ['a msg() string', 'src/msg.ts', changeText],
    ['a missing key', 'src/variables.tsx', () => undefined],
  ])(
    'rescans only the file of %s edited in en.json',
    async (_name, file, change) => {
      await inProject(project, () =>
        expectWarmGenerate(editEntries(file, change), [file])
      );
    }
  );

  it('rescans a file whose metadata in gt-lock.json no longer gives the hash of its content', async () => {
    await inProject(project, () =>
      expectWarmGenerate(() => {
        const lock = JSON.parse(fs.readFileSync('gt-lock.json', 'utf8'));
        const [entry] = lock.extractionCache.files['src/context.tsx'].entries;
        entry.metadata.context = 'menu';
        fs.writeFileSync('gt-lock.json', JSON.stringify(lock));
      }, ['src/context.tsx'])
    );
  });

  it.each<[string, (translationFile: string) => void]>([
    ['missing', (file) => fs.rmSync(file)],
    ['unparsable', (file) => fs.writeFileSync(file, '{')],
    ['not an object', (file) => fs.writeFileSync(file, '[]')],
  ])(
    'rescans every file with entries when en.json is %s',
    async (_name, edit) => {
      await inProject(project, () => expectWarmGenerate(edit, sourceFiles));
    }
  );
});
