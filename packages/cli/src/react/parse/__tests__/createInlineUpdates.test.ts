import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, describe, test, expect, vi } from 'vitest';
import { extractFromSvelteProject } from '@generaltranslation/svelte-extractor/integration';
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
  ResolvedGTParsingFlags,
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
    {} as ResolvedGTParsingFlags,
    parsingOptions,
    []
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
    // Some seeds keep <Select>/<Plural> children to cover their extraction.
    expect(
      result.warnings.filter(
        (warning) => !warning.includes('does not render its children')
      )
    ).toEqual([]);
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
   * <T> props written as plain string literals (context="...", id="...") must
   * reach metadata so hashing and registration see them, giving the same
   * context-ful hash the runtime and the compiler compute.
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

      // $context="..." is not read as the context
      const [prefixed] = updatesWith('"Cover"');
      expect(prefixed.metadata.context).toBeUndefined();
      expect(prefixed.metadata.hash).toEqual(
        hashSource({ source: prefixed.source, dataFormat: prefixed.dataFormat })
      );

      const [withId] = updatesWith('"Spine"');
      expect(withId.metadata.id).toEqual('book-id');
    });

    test('maxChars="10" (string-typed) is rejected like maxChars={"10"}', async () => {
      const result = await scanFixtures('max-chars-string.tsx');

      expect(
        result.errors.some((e) => e.toLowerCase().includes('maxchars'))
      ).toBe(true);
    });
  });
});

describe('a <T> imported under another name', () => {
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-alias-cli-'));
  afterAll(() => fs.rmSync(projectDir, { recursive: true, force: true }));
  const scanCode = (name: string, code: string) => {
    const file = path.join(projectDir, name);
    fs.writeFileSync(file, code);
    return scan(Libraries.GT_REACT, [file]);
  };

  test('is extracted as a <T> is', async () => {
    const result = await scanCode(
      'alias.tsx',
      `import { T as Translate } from 'gt-react';
export const Save = () => <Translate context="button">Save</Translate>;`
    );

    expect(result.errors).toEqual([]);
    expect(
      result.updates.map((update) => [update.source, update.metadata.hash])
    ).toEqual([
      [
        'Save',
        hashSource({ source: 'Save', context: 'button', dataFormat: 'JSX' }),
      ],
    ]);
  });

  test('is checked as a <T> is', async () => {
    const result = await scanCode(
      'alias-spread.tsx',
      `import { T as Translate } from 'gt-react';
export const Save = (props: object) => <Translate {...props}>Save</Translate>;`
    );

    expect(result.updates).toEqual([]);
    expect(result.errors).toEqual([
      expect.stringContaining('<T> cannot take a spread attribute'),
    ]);
  });
});

describe('gt-svelte string calls in JavaScript and TypeScript modules', () => {
  const CALLS = `import { msg, useGT } from 'gt-svelte';
export const save = msg('Save');
export function label() {
  const t = useGT();
  return t('Hello, {name}!', { name: 'Ada' });
}
export const close = msg('Close', { $context: 'button', $id: 'close' });
`;
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-svelte-cli-'));
  const moduleFile = path.join(projectDir, 'messages.ts');
  fs.writeFileSync(moduleFile, CALLS);
  fs.writeFileSync(
    path.join(projectDir, 'Messages.svelte'),
    `<script module lang="ts">${CALLS}</script>`
  );
  afterAll(() => fs.rmSync(projectDir, { recursive: true, force: true }));

  const filePaths = [path.relative(process.cwd(), moduleFile)];

  test('are extracted in a gt-svelte project', async () => {
    const result = await scan(Libraries.GT_SVELTE, [moduleFile]);

    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.updates).toEqual([
      {
        dataFormat: 'ICU',
        source: 'Save',
        metadata: {
          hash: hashSource({ source: 'Save', dataFormat: 'ICU' }),
          filePaths,
        },
      },
      {
        dataFormat: 'ICU',
        source: 'Hello, {name}!',
        metadata: {
          hash: hashSource({ source: 'Hello, {name}!', dataFormat: 'ICU' }),
          filePaths,
        },
      },
      {
        dataFormat: 'ICU',
        source: 'Close',
        metadata: {
          context: 'button',
          id: 'close',
          hash: hashSource({
            source: 'Close',
            context: 'button',
            dataFormat: 'ICU',
          }),
          filePaths,
        },
      },
    ]);
  });

  test('match the same calls in a .svelte file', async () => {
    const fromModule = await scan(Libraries.GT_SVELTE, [moduleFile]);
    const fromComponent = await extractFromSvelteProject(projectDir, [
      'Messages.svelte',
    ]);

    expect(fromComponent.updates).toHaveLength(3);
    expect(
      fromModule.updates.map((update) => ({
        ...update,
        metadata: { ...update.metadata, filePaths: ['Messages.svelte'] },
      }))
    ).toEqual(fromComponent.updates);
  });

  test('are not extracted in a React project', async () => {
    const reactFile = path.join(projectDir, 'react.ts');
    fs.writeFileSync(reactFile, CALLS.replace('gt-svelte', 'gt-react'));

    expect((await scan(Libraries.GT_REACT, [moduleFile])).updates).toEqual([]);
    // msg('Save') is a message tree there; the calls with options are not.
    expect(
      (await scan(Libraries.GT_REACT, [reactFile])).updates.map(
        ({ dataFormat, source }) => ({ dataFormat, source })
      )
    ).toEqual([{ dataFormat: 'MESSAGE_TREE', source: 'Save' }]);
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
