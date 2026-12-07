import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { describe, test, expect, vi } from 'vitest';
import { createInlineUpdates } from '../createInlineUpdates.js';
import {
  getPathsAndAliases,
  hasTranslationEntryPoints,
  mayHaveTranslationEntryPoints,
} from '../../jsx/utils/getPathsAndAliases.js';
import { parse } from '@babel/parser';
import { scanFilesInThreads, scanThreads } from '../scanPool.js';
import { clearParsingCaches } from '../../jsx/utils/parseStringFunction.js';
import { matchFiles } from '../../../fs/matchFiles.js';
import { hashSource } from 'generaltranslation/id';
import type {
  GTParsingFlags,
  ParsingConfigOptions,
} from '../../../types/parsing.js';
import {
  GT_LIBRARIES_UPSTREAM,
  Libraries,
  type GTLibrary,
} from '../../../types/libraries.js';

vi.mock('../../../fs/matchFiles.js', () => ({ matchFiles: vi.fn() }));
vi.mock('../scanPool.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../scanPool.js')>();
  return {
    ...actual,
    scanThreads: vi.fn(actual.scanThreads),
    scanFilesInThreads: vi.fn(actual.scanFilesInThreads),
  };
});
vi.mock('@babel/parser', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@babel/parser')>();
  return { ...actual, parse: vi.fn(actual.parse) };
});
vi.mock('../../jsx/utils/getPathsAndAliases.js', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../jsx/utils/getPathsAndAliases.js')
    >();
  return { ...actual, getPathsAndAliases: vi.fn(actual.getPathsAndAliases) };
});

const parsingOptions: ParsingConfigOptions = {
  conditionNames: ['browser', 'module', 'import', 'require', 'default'],
};

/** Runs createInlineUpdates over the given files. */
function scan(pkg: GTLibrary, files: string[]) {
  vi.mocked(matchFiles).mockReturnValue(files);
  return createInlineUpdates(
    pkg,
    false,
    undefined,
    {} as GTParsingFlags,
    parsingOptions
  );
}

// The seeds are shared with the compiler, vue and vue-extractor packages
describe('createInlineUpdates on tests/seeds', () => {
  const SEEDS = path.join(__dirname, '../../../../../../tests/seeds');
  // These seeds have errors (they contain {undefined}, which is disallowed)
  const SEEDS_WITH_ERRORS = [
    'complex-cases/many-edge-cases',
    'complex-cases/more-extreme-edge-cases',
    'complex-cases/whitespace',
    't-component/simple/expressions/static-special-identifiers',
  ];

  /** Directories below `dir` that hold a page.tsx and its expected.json. */
  function seedDirs(dir: string): string[] {
    if (
      fs.existsSync(path.join(dir, 'expected.json')) &&
      fs.existsSync(path.join(dir, 'page.tsx'))
    ) {
      return [path.relative(SEEDS, dir)];
    }
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) => seedDirs(path.join(dir, entry.name)));
  }

  const seeds = seedDirs(SEEDS).filter(
    (seed) => !SEEDS_WITH_ERRORS.includes(seed.split(path.sep).join('/'))
  );

  test.each(seeds)('%s', async (seed) => {
    const expected = JSON.parse(
      fs.readFileSync(path.join(SEEDS, seed, 'expected.json'), 'utf8')
    );

    const result = await scan(Libraries.GT_NEXT, [
      path.join(SEEDS, seed, 'page.tsx'),
    ]);

    // A seed without updates must explain why
    if (result.updates.length === 0) {
      expect(result.warnings.length || result.errors.length).toBeGreaterThan(0);
      return;
    }
    expect(result.warnings).toEqual([]);
    expect(result.errors).toEqual([]);

    for (const update of result.updates) {
      if (!update.metadata.hash || !update.source) continue;
      if (expected.static) {
        expect(expected.content).toHaveProperty(update.metadata.hash);
        continue;
      }
      const { context, maxChars } = update.metadata;
      expect(update.metadata.hash).toEqual(
        hashSource({
          source: update.source,
          ...(context && { context }),
          ...(maxChars && { maxChars }),
          dataFormat: update.dataFormat,
        })
      );
    }
  });
});

describe('<T> props', () => {
  const FIXTURES = path.join(__dirname, '__fixtures__/context-props');
  const scanFixtures = (...files: string[]) =>
    scan(
      Libraries.GT_REACT,
      files.map((file) => path.join(FIXTURES, file))
    );

  /**
   * <T> props written as plain string literals ($context="...", $id="...")
   * must be name-mapped into metadata so hashing and registration see them.
   *
   * Previously only the expression-container path ($context={"..."}) applied
   * mapAttributeName; the string-literal path stored metadata.$context, which
   * calculateHashes (reads metadata.context) never saw. Every
   * <T $context="..."> was therefore registered under a context-LESS hash,
   * while the runtime and the compiler both compute context-FUL hashes — so
   * translation lookups for context-carrying <T> components always missed.
   */
  describe('string-literal props', () => {
    test('reach the metadata and the hash', async () => {
      const result = await scanFixtures('page.tsx');
      const updatesWith = (text: string) =>
        result.updates.filter((u) => JSON.stringify(u.source).includes(text));

      expect(result.errors).toEqual([]);

      // Two different contexts on identical children must NOT dedupe into one
      const bookUpdates = updatesWith('"Book"');
      expect(bookUpdates.map((u) => u.metadata.context).sort()).toEqual([
        'A call-to-action that reserves a hotel stay',
        'A noun meaning a printed publication',
      ]);
      // Hashes must be the context-ful hashes the runtime computes at lookup
      for (const update of bookUpdates) {
        expect(update.metadata.hash).toEqual(
          hashSource({
            source: update.source,
            context: update.metadata.context as string,
            dataFormat: update.dataFormat,
          })
        );
      }

      // The unprefixed form keeps working
      expect(updatesWith('"Cover"').map((u) => u.metadata.context)).toEqual([
        'an unprefixed context prop',
      ]);

      // $id="..." maps to metadata.id
      const [withId] = updatesWith('"Spine"');
      expect(withId.metadata.id).toEqual('book-id');
      expect(withId.metadata).not.toHaveProperty('$id');
    });

    test('$maxChars="10" (string-typed) is rejected like maxChars={"10"}', async () => {
      const result = await scanFixtures('max-chars-string.tsx');

      expect(
        result.errors.some((e) => e.toLowerCase().includes('maxchars'))
      ).toBe(true);
    });
  });

  /**
   * The CLI scan emits ONE consolidated warning (never an error) listing
   * every occurrence of deprecated $-prefixed sugar props on <T> components
   * as file:line:column, covering both the string-literal ($context="...")
   * and expression-container ($context={"..."}) forms.
   */
  describe('deprecated $-prefixed prop warning', () => {
    /**
     * Expected file:line:column for each occurrence of an attribute in a
     * fixture. Bare boolean attributes (`<T $requiresReview>`) carry no `=`,
     * so they are matched on the closing bracket instead.
     */
    function expectedLocations(file: string, attr: string, bare = false) {
      const fullPath = path.join(FIXTURES, file);
      const lines = fs.readFileSync(fullPath, 'utf8').split('\n');
      return lines.flatMap((line, index) => {
        const column = line.indexOf(bare ? `${attr}>` : `${attr}=`);
        return column === -1
          ? []
          : [`${fullPath}:${index + 1}:${column} (${attr})`];
      });
    }

    test('one consolidated warning lists all occurrences across files and forms', async () => {
      const result = await scanFixtures('page.tsx', 'expression-container.tsx');

      expect(result.errors).toEqual([]);
      // Fires exactly once, no matter how many occurrences
      const deprecations = result.warnings.filter((w) =>
        w.includes('deprecated')
      );
      expect(deprecations).toHaveLength(1);
      const [warning] = deprecations;

      // String-literal forms: two $context and one $id in page.tsx
      // Expression-container forms: $context={...}, $maxChars={...}, and
      // $requiresReview in both the bare and ={true} forms
      const expected = [
        ...expectedLocations('page.tsx', '$context'),
        ...expectedLocations('page.tsx', '$id'),
        ...expectedLocations('expression-container.tsx', '$context'),
        ...expectedLocations('expression-container.tsx', '$maxChars'),
        ...expectedLocations('expression-container.tsx', '$requiresReview'),
        ...expectedLocations(
          'expression-container.tsx',
          '$requiresReview',
          true
        ),
      ];
      expect(expected).toHaveLength(7);
      for (const location of expected) {
        expect(warning).toContain(location);
      }
      // Advises the unprefixed forms and the removal horizon
      expect(warning).toContain('unprefixed');
      expect(warning).toContain('next major version');
    });

    test('no deprecation warning when only unprefixed props are used', async () => {
      const result = await scanFixtures('unprefixed.tsx');

      expect(result.errors).toEqual([]);
      expect(result.warnings.filter((w) => w.includes('deprecated'))).toEqual(
        []
      );
    });
  });
});

describe('<T> through a namespace import', () => {
  const FIXTURES = path.join(__dirname, '__fixtures__/namespace-t');
  const fixture = (file: string) => path.join(FIXTURES, file);

  test.each([
    [Libraries.GT_NEXT, 'gt-next'],
    [Libraries.GT_NEXT, 'gt-next/client'],
    [Libraries.GT_NEXT, 'gt-next/server'],
    [Libraries.GT_REACT, 'gt-react'],
    [Libraries.GT_REACT, 'gt-react/browser'],
    [Libraries.GT_REACT_NATIVE, 'gt-react-native'],
    [Libraries.GT_TANSTACK_START, 'gt-tanstack-start'],
    [Libraries.GT_REACT_CORE, '@generaltranslation/react-core'],
  ])('%s extracts <GT.T> imported from %s', async (pkg, source) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-namespace-t-'));
    const copy = (name: string) => {
      const file = path.join(dir, name);
      fs.writeFileSync(
        file,
        fs
          .readFileSync(fixture(name), 'utf8')
          .replace("from 'gt-next'", `from '${source}'`)
      );
      return file;
    };
    try {
      const namespaced = await scan(pkg, [copy('namespace.tsx')]);
      const named = await scan(pkg, [copy('named.tsx')]);

      expect(namespaced.errors).toEqual([]);
      expect(namespaced.warnings).toEqual([]);
      expect(namespaced.updates).toHaveLength(3);
      expect(
        namespaced.updates.map((u) => [u.source, u.metadata.hash])
      ).toEqual(named.updates.map((u) => [u.source, u.metadata.hash]));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('reads nested variables, id and context with the hash the runtime computes', async () => {
    const { updates, errors } = await scan(Libraries.GT_NEXT, [
      fixture('namespace.tsx'),
    ]);
    expect(errors).toEqual([]);

    const greeting = updates.find((u) => u.metadata.id === 'inbox-greeting');
    const greetingSource = ['Hello, ', { i: 1, k: '_gt_value_1', v: 'v' }, '!'];
    const context = 'A greeting at the top of the inbox';
    expect(greeting?.source).toEqual(greetingSource);
    expect(greeting?.metadata.context).toBe(context);
    expect(greeting?.metadata.hash).toBe(
      hashSource({ source: greetingSource, context, dataFormat: 'JSX' })
    );

    const count = updates.find((u) =>
      JSON.stringify(u.source).includes('new messages')
    );
    const countSource = [
      'You have ',
      { i: 1, k: '_gt_n_1', v: 'n' },
      ' new messages.',
    ];
    expect(count?.source).toEqual(countSource);
    expect(count?.metadata.hash).toBe(
      hashSource({ source: countSource, dataFormat: 'JSX' })
    );

    const plan = updates.find((u) =>
      JSON.stringify(u.source).includes('Free plan')
    );
    expect(plan?.source).toMatchObject({
      t: 'Branch',
      d: { b: { pro: { c: 'Pro plan' } } },
      c: 'Free plan',
    });
    expect(plan?.metadata.hash).toBe(
      hashSource({ source: plan!.source, dataFormat: 'JSX' })
    );
  });

  test('reads <T> imported under another name', async () => {
    const aliased = await scan(Libraries.GT_NEXT, [fixture('aliased.tsx')]);
    const named = await scan(Libraries.GT_NEXT, [fixture('named.tsx')]);

    expect(aliased.errors).toEqual([]);
    expect(aliased.updates).toHaveLength(3);
    expect(aliased.updates.map((u) => u.metadata.hash)).toEqual(
      named.updates.map((u) => u.metadata.hash)
    );
  });

  // The compiler's jsxInsertionE2E test checks the same hashes on compiled.js.
  test('auto JSX injection extracts the hashes the compiler and the runtime use', async () => {
    const app = path.join(
      __dirname,
      '../../../../../../tests/apps/compiler-cli-parity'
    );
    const dir = path.join(app, 'fixtures/namespace-import');
    vi.mocked(matchFiles).mockReturnValue([
      path.join(app, 'src/cases/namespace-import/index.tsx'),
      path.join(dir, 'shadowed.tsx'),
    ]);
    const { updates, errors } = await createInlineUpdates(
      Libraries.GT_REACT,
      false,
      undefined,
      { enableAutoJsxInjection: true } as GTParsingFlags,
      parsingOptions
    );

    expect(errors).toEqual([]);
    expect(
      Object.fromEntries(updates.map((u) => [u.metadata.hash, u.source]))
    ).toEqual(
      JSON.parse(fs.readFileSync(path.join(dir, 'hashes.json'), 'utf8'))
    );
    for (const { source, metadata } of updates) {
      const { context } = metadata;
      expect(metadata.hash).toBe(
        hashSource({ source, ...(context && { context }), dataFormat: 'JSX' })
      );
    }
  });

  // The compiler's jsxInsertionE2E test checks the same pairs.
  const equivalents: {
    case: string;
    library: GTLibrary;
    named: string;
    namespace: string;
  }[] = JSON.parse(
    fs.readFileSync(
      path.join(
        __dirname,
        '../../../../../../tests/apps/compiler-cli-parity/fixtures/namespace-import/named-equivalents.json'
      ),
      'utf8'
    )
  );
  test.each(equivalents)(
    'auto JSX injection extracts $case as it does for a named import',
    async ({ library, named, namespace }) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-namespace-t-'));
      const extract = async (code: string) => {
        const file = path.join(dir, 'page.tsx');
        fs.writeFileSync(file, code);
        vi.mocked(matchFiles).mockReturnValue([file]);
        const { updates, errors } = await createInlineUpdates(
          library,
          false,
          undefined,
          { enableAutoJsxInjection: true } as GTParsingFlags,
          parsingOptions
        );
        return { updates, errors };
      };
      expect(await extract(namespace)).toEqual(await extract(named));
    }
  );

  test('ignores a namespace from another package and other members of a GT namespace', async () => {
    const result = await scan(Libraries.GT_NEXT, [
      fixture('other-namespace.tsx'),
    ]);
    expect(result.errors).toEqual([]);
    expect(result.updates).toEqual([]);
  });
});

describe('skipping files with no translation entry points', () => {
  const FIXTURES = path.join(__dirname, '__fixtures__/entry-points');
  const fixture = (file: string) => path.join(FIXTURES, file);
  const pkgs = [Libraries.GT_REACT, Libraries.GT_NEXT];

  const parseCode = (code: string) =>
    parse(code, { sourceType: 'module', plugins: ['jsx', 'typescript'] });

  test.each([
    ["import { T } from 'gt-next';", true],
    ["import { T } from 'gt-next/client';", true],
    ["function f() { const { useGT } = require('gt-react'); }", true],
    ['const a = t`Hello`;', true],
    ['const a = t<string>`Hello`;', true],
    ['function f() { return [...t`Hello`]; }', true],
    ["import { useState } from 'react';", false],
    ["const note = 'see gt-next docs';", false],
    ['const a = format`Hello`;', false],
    ["const a = t('Hello');", false],
  ])('%s -> %s', (code, expected) => {
    expect(hasTranslationEntryPoints(parseCode(code), pkgs)).toBe(expected);
  });

  test.each([
    ["import { T } from 'gt-next';", true],
    ["const { useGT } = require('gt-react');", true],
    ['// see the gt-next docs', true],
    ['const a = t`Hello`;', true],
    ['const a = t /* note */ <string>`Hello`;', true],
    ['const t = 1;', true],
    ["import { useState } from 'react';", false],
    ['const a = format`Hello`;', false],
    ['const $t = 1; const at = 2;', false],
  ])('text check: %s -> %s', (code, expected) => {
    expect(mayHaveTranslationEntryPoints(code, pkgs, true)).toBe(expected);
  });

  test('text check ignores the global tag when global tags are not extracted', () => {
    expect(
      mayHaveTranslationEntryPoints('const a = t`Hello`;', pkgs, false)
    ).toBe(false);
  });

  test('accepts every seed and fixture file where the scanner finds something', () => {
    const upstream = GT_LIBRARIES_UPSTREAM[Libraries.GT_NEXT];
    const sourceFiles = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return sourceFiles(full);
        return /\.(js|jsx|ts|tsx)$/.test(entry.name) ? [full] : [];
      });
    const files = [
      ...sourceFiles(path.join(__dirname, '../../../../../../tests/seeds')),
      ...sourceFiles(path.join(__dirname, '__fixtures__')),
    ];

    let filesWithContent = 0;
    for (const file of files) {
      const code = fs.readFileSync(file, 'utf8');
      const ast = parseCode(code);
      const found = getPathsAndAliases(ast, upstream);
      if (
        found.inlineTranslationPaths.length === 0 &&
        found.translationComponentPaths.length === 0 &&
        Object.keys(found.importAliases).length === 0
      ) {
        continue;
      }
      filesWithContent++;
      expect(mayHaveTranslationEntryPoints(code, upstream, true), file).toBe(
        true
      );
      expect(hasTranslationEntryPoints(ast, upstream), file).toBe(true);
    }
    expect(filesWithContent).toBeGreaterThan(50);
  });

  test('a global tagged template is found in a file without a GT import', async () => {
    const result = await scan(Libraries.GT_NEXT, [fixture('global-tag.ts')]);

    expect(result.errors).toEqual([]);
    expect(result.updates.map((update) => update.source)).toEqual([
      'Global tag with no GT import',
    ]);
  });

  test('content reached through derive and passed functions is still found in files without a GT reference', async () => {
    const result = await scan(Libraries.GT_NEXT, [
      fixture('helpers.ts'),
      fixture('labels.ts'),
      fixture('page.tsx'),
    ]);

    expect(result.errors).toEqual([]);
    expect(result.updates.map((update) => update.source)).toEqual([
      'Label from a file with no GT import',
      'Second label',
      'We went to the park today',
      'We went to the beach today',
      ['Hello ', { t: 'Derive', i: 1, c: 'the boy' }, ', welcome.'],
      ['Hello ', { t: 'Derive', i: 1, c: 'the girl' }, ', welcome.'],
    ]);
  });

  test('a file with no GT reference in its text is not parsed', async () => {
    vi.mocked(parse).mockClear();

    const result = await scan(Libraries.GT_NEXT, [fixture('plain.tsx')]);

    expect(result.updates).toEqual([]);
    expect(parse).not.toHaveBeenCalled();
  });

  test('a file that only mentions GT is parsed but not traversed', async () => {
    vi.mocked(parse).mockClear();
    vi.mocked(getPathsAndAliases).mockClear();

    const result = await scan(Libraries.GT_NEXT, [fixture('mentions-only.ts')]);

    expect(result.updates).toEqual([]);
    expect(parse).toHaveBeenCalledTimes(1);
    expect(getPathsAndAliases).not.toHaveBeenCalled();
  });

  test('auto JSX injection still scans a file without a GT reference', async () => {
    vi.mocked(matchFiles).mockReturnValue([fixture('plain.tsx')]);

    const result = await createInlineUpdates(
      Libraries.GT_NEXT,
      false,
      undefined,
      { enableAutoJsxInjection: true } as GTParsingFlags,
      parsingOptions
    );

    expect(result.updates.map((update) => update.source)).toEqual([
      'Plain text with no GT reference',
    ]);
  });
});

describe('a helper given translation functions of different hooks', () => {
  const FIXTURES = path.join(__dirname, '__fixtures__/mixed-callbacks');
  const entries = async (...files: string[]) => {
    clearParsingCaches();
    const result = await scan(
      Libraries.GT_NEXT,
      files.map((file) => path.join(FIXTURES, file))
    );
    return result.updates
      .map((update) => [update.source, update.metadata.context ?? null])
      .sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  };

  // useGT reads the inline context and useMessages ignores it, whichever file is scanned first.
  test.each([
    [['withGT.tsx', 'withMessages.tsx']],
    [['withMessages.tsx', 'withGT.tsx']],
  ])('is extracted once per hook, scanning %j', async (files) => {
    expect(await entries(...files)).toEqual([
      ['Book', 'noun'],
      ['Book', null],
    ]);
  });
});

describe('choosing threads', () => {
  const scanWith = (parsingFlags: Partial<GTParsingFlags>) => {
    vi.mocked(scanThreads).mockReturnValueOnce(2);
    vi.mocked(scanFilesInThreads).mockClear();
    vi.mocked(matchFiles).mockReturnValue([
      path.join(__dirname, '__fixtures__/entry-points/page.tsx'),
    ]);
    return createInlineUpdates(
      Libraries.GT_NEXT,
      false,
      undefined,
      parsingFlags as GTParsingFlags,
      parsingOptions
    );
  };

  test('scans in threads when the pool offers them', async () => {
    await scanWith({});
    expect(scanFilesInThreads).toHaveBeenCalledTimes(1);
  });

  // What a file reached through an import yields depends on the first caller in these modes.
  test.each([
    [{ enableAutoJsxInjection: true }],
    [{ includeSourceCodeContext: true }],
  ])('scans in one thread with %o', async (parsingFlags) => {
    await scanWith(parsingFlags);
    expect(scanFilesInThreads).not.toHaveBeenCalled();
  });
});
