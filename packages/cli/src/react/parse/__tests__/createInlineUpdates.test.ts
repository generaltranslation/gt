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
import { getSourceParserPlugins } from '../../jsx/utils/sourceParserPlugins.js';
import { scanFilesInThreads, scanThreads } from '../scanPool.js';
import { extractMessageTrees } from '../../jsx/utils/stringParsing/extractMessageTrees/index.js';
import { createHelperFollower } from '../../jsx/utils/stringParsing/extractMessageTrees/followHelpers.js';
import { matchFiles } from '../../../fs/matchFiles.js';
import { logger } from '../../../console/logger.js';
import { getValidateJson } from '../../../translation/validate.js';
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
    [],
    undefined,
    undefined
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

  test('inherit review when a module mixes explicit and inherited settings', async () => {
    const file = path.join(projectDir, 'shared.ts');
    fs.writeFileSync(
      file,
      `import { msg } from 'gt-svelte';
      msg('Save', { $requiresReview: false }); msg('Save');
      msg('Open'); msg('Open', { $requiresReview: false });
      msg('Close', { $requiresReview: false }); msg('Close', { $requiresReview: false });`
    );
    const result = await scan(Libraries.GT_SVELTE, [file]);
    expect(
      result.updates.map(({ metadata }) => metadata.requiresReview)
    ).toEqual([undefined, undefined, false]);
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
  const pkgs = GT_LIBRARIES_UPSTREAM[Libraries.GT_NEXT];

  const parseCode = (code: string) =>
    parse(code, { sourceType: 'module', plugins: ['jsx', 'typescript'] });

  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-entry-cli-'));
  afterAll(() => fs.rmSync(projectDir, { recursive: true, force: true }));
  const scanCode = (
    name: string,
    code: string,
    skippedFiles: string[] = []
  ) => {
    const file = path.join(projectDir, name);
    fs.writeFileSync(file, code);
    vi.mocked(matchFiles).mockReturnValue([file]);
    return createInlineUpdates(
      Libraries.GT_NEXT,
      false,
      undefined,
      {} as ResolvedGTParsingFlags,
      parsingOptions,
      skippedFiles,
      undefined,
      undefined
    );
  };

  test.each([
    ["import { T } from 'gt-next';", true],
    ["import { T } from 'gt-next/client';", true],
    ["function f() { const { useGT } = require('gt-react'); }", true],
    // Every upstream package and entry, and the loads and re-exports the scan warns about.
    ["import { t } from 'gt-i18n';", true],
    ["import { T as Translate } from 'gt-react';", true],
    ["import { getGT } from 'gt-next/server';", true],
    ["import { msg } from '@generaltranslation/react-core/pure';", true],
    ["import * as gt from 'gt-react';", true],
    ["export { t } from 'gt-react';", true],
    ["export * from 'gt-i18n';", true],
    ["async function f() { return (await import('gt-react')).t; }", true],
    ["require('gt-react');", true],
    ["import { T } from 'gt-\\x6eext';", true],
    // A tag is followed from its import: there is no global tag.
    ['const a = t`Hello`;', false],
    ['const a = t<string>`Hello`;', false],
    ['function f() { return [...t`Hello`]; }', false],
    ["import { useState } from 'react';", false],
    ["const note = 'see gt-next docs';", false],
    ['const a = format`Hello`;', false],
    ["const a = t('Hello');", false],
    // Neither a package the project's library builds on, nor a subpath of one.
    ["import { T } from 'gt-react-native';", false],
    ["import { T } from 'gt-next-intl';", false],
  ])('%s -> %s', (code, expected) => {
    expect(hasTranslationEntryPoints(parseCode(code), pkgs)).toBe(expected);
  });

  test.each([
    ["import { T } from 'gt-next';", true],
    ["const { useGT } = require('gt-react');", true],
    ['// see the gt-next docs', true],
    ["import { t } from 'gt-i18n';", true],
    ["import { msg } from '@generaltranslation/react-core/pure';", true],
    // An escape can spell a package the text does not show.
    ["import { T } from 'gt-\\x6eext';", true],
    ["import { useState } from 'react';", false],
    ['const a = format`Hello`;', false],
    ['const a = t`Hello`;', false],
    ['const t = 1;', false],
  ])('text check: %s -> %s', (code, expected) => {
    expect(mayHaveTranslationEntryPoints(code, pkgs)).toBe(expected);
  });

  test('accepts every seed and fixture file where the scanner finds something', async () => {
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
      const ast = parse(code, {
        sourceType: 'module',
        plugins: getSourceParserPlugins(file),
      });
      const found = getPathsAndAliases(ast, pkgs);
      const output = { updates: [], errors: [], warnings: new Set<string>() };
      await extractMessageTrees(
        ast,
        pkgs,
        { file },
        output,
        createHelperFollower(parsingOptions, [])
      );
      if (
        found.translationComponentPaths.length === 0 &&
        Object.keys(found.importAliases).length === 0 &&
        output.updates.length === 0 &&
        output.errors.length === 0 &&
        output.warnings.size === 0
      ) {
        continue;
      }
      filesWithContent++;
      expect(mayHaveTranslationEntryPoints(code, pkgs), file).toBe(true);
      expect(hasTranslationEntryPoints(ast, pkgs), file).toBe(true);
    }
    expect(filesWithContent).toBeGreaterThan(50);
  });

  // No tag is global, so a file with only such a tag has no entry point.
  test('a tagged template whose tag is not imported is not extracted, with or without skipping', async () => {
    vi.mocked(matchFiles).mockReturnValue([fixture('global-tag.ts')]);
    const unskipped = await createInlineUpdates(
      Libraries.GT_NEXT,
      false,
      undefined,
      { enableAutoJsxInjection: true } as ResolvedGTParsingFlags,
      parsingOptions,
      [],
      undefined,
      undefined
    );
    const skipped = await scan(Libraries.GT_NEXT, [fixture('global-tag.ts')]);

    expect(unskipped).toEqual({ updates: [], errors: [], warnings: [] });
    expect(skipped).toEqual(unskipped);
  });

  test.each([
    [
      'a t from gt-i18n',
      "import { t } from 'gt-i18n';\nexport const a = t`From gt-i18n`;",
      ['From gt-i18n'],
    ],
    [
      'a msg from a react-core entry',
      "import { msg } from '@generaltranslation/react-core/pure';\nexport const a = msg`From react-core`;",
      ['From react-core'],
    ],
    [
      'a getGT() tag from gt-next/server',
      "import { getGT } from 'gt-next/server';\nexport async function f() {\n  const t = await getGT();\n  return t`From getGT`;\n}",
      ['From getGT'],
    ],
    [
      'a <T> under another name',
      "import { T as Translate } from 'gt-react';\nexport const A = () => <Translate>From an alias</Translate>;",
      ['From an alias'],
    ],
    [
      'a <T> from require()',
      "const { T } = require('gt-next');\nexport const A = () => <T>From require</T>;",
      ['From require'],
    ],
    [
      'a package spelled with an escape',
      "import { T } from 'gt-\\x6eext';\nexport const A = () => <T>From an escape</T>;",
      ['From an escape'],
    ],
  ])('%s is still extracted', async (name, code, sources) => {
    const result = await scanCode(`${name.replaceAll(/\W/g, '-')}.tsx`, code);

    expect(result.errors).toEqual([]);
    expect(result.updates.map((update) => update.source)).toEqual(sources);
  });

  test.each([
    ["import { T, derive } from 'gt-react';", 'T', 'derive'],
    ["const { T, derive } = require('gt-react');", 'T', 'derive'],
    ["const { T, derive: describe } = require('gt-react');", 'T', 'describe'],
    ["import * as GT from 'gt-react';", 'GT.T', 'GT.derive'],
    ["const GT = require('gt-react');", 'GT.T', 'GT.derive'],
  ])(
    'extracts both derived context keys with %s',
    async (setup, tag, helper) => {
      const result = await scanCode(
        'context.tsx',
        `${setup} export const page = <${tag} context={${helper}(verb ? 'action' : 'noun')}>Book</${tag}>;`
      );
      expect(result.errors).toEqual([]);
      expect(
        result.updates.map(({ metadata }) => [metadata.context, metadata.hash])
      ).toEqual(
        ['action', 'noun'].map((context) => [
          context,
          hashSource({ source: 'Book', context, dataFormat: 'JSX' }),
        ])
      );
      expect(result.warnings).toEqual([]);
    }
  );

  test('rejects a shadowed derived context helper', async () => {
    const result = await scanCode(
      'shadow.tsx',
      `const { T, derive } = require('gt-react');
      export function Page(derive) { return <T context={derive(verb ? 'action' : 'noun')}>Book</T>; }`
    );
    expect(result.updates).toEqual([]);
    expect(result.errors).toContainEqual(
      expect.stringContaining('Could not resolve')
    );
  });

  test.each([
    "import * as GT from 'gt-react';",
    "const GT = require('gt-react');",
  ])(
    'a namespace used only for JSX needs no message helper warning: %s',
    async (setup) => {
      const result = await scanCode(
        'namespace.tsx',
        setup + ' export const App = () => <GT.T>Save</GT.T>;'
      );
      expect(result.warnings).toEqual([]);
      expect(result.updates.map((update) => update.source)).toEqual(['Save']);
    }
  );

  test.each([
    ['a re-export', "export { t } from 'gt-react';"],
    ['an export *', "export * from 'gt-i18n';"],
    ['an import()', "export const load = () => import('gt-react');"],
    ['a require()', "module.exports = require('gt-react');"],
    ['a required namespace', "const GT = require('gt-react'); GT.msg`Save`;"],
    ['a namespace import', "import * as gt from 'gt-react';\nexport { gt };"],
  ])(
    '%s still warns that its messages are not extracted',
    async (name, code) => {
      const result = await scanCode(`${name.replaceAll(/\W/g, '-')}.ts`, code);

      expect(result.warnings).toEqual([
        expect.stringContaining('only named imports are followed'),
      ]);
    }
  );

  test('content reached through derive and passed functions is still found in files without a GT reference', async () => {
    const result = await scan(Libraries.GT_NEXT, [
      fixture('helpers.ts'),
      fixture('labels.ts'),
      fixture('page.tsx'),
    ]);

    expect(result.warnings).toEqual([]);
    expect(result.errors).toEqual([]);
    // In the order this scan reads a file: its own tagged templates, the functions its tag is passed to, then <T>.
    expect(result.updates.map((update) => update.source)).toEqual([
      'We went to the beach today',
      'We went to the park today',
      'Label from a file with no GT import',
      'Second label',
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
      { enableAutoJsxInjection: true } as ResolvedGTParsingFlags,
      parsingOptions,
      [],
      undefined,
      undefined
    );

    expect(result.updates.map((update) => update.source)).toEqual([
      'Plain text with no GT reference',
    ]);
  });

  test('a declaration file is read as one, where a const needs no initializer', async () => {
    const skippedFiles: string[] = [];
    await scanCode(
      'components.d.ts',
      "import type { T } from 'gt-react';\nexport const Translation: typeof T;",
      skippedFiles
    );

    expect(skippedFiles).toEqual([]);
  });

  // gt generate keeps saved translations, and --check fails, for a skipped file.
  describe('a file that does not parse', () => {
    const UNFINISHED = 'export const unfinished =';

    test('is a skipped file when it names a GT package', async () => {
      const skippedFiles: string[] = [];
      const logged = vi.spyOn(logger, 'error').mockImplementation(() => {});
      await scanCode(
        'broken-gt.ts',
        `import { t } from 'gt-i18n';\n${UNFINISHED}`,
        skippedFiles
      );

      expect(skippedFiles).toEqual([path.join(projectDir, 'broken-gt.ts')]);
      expect(logged).toHaveBeenCalledWith(
        expect.stringContaining('broken-gt.ts')
      );
      logged.mockRestore();
    });

    const validate = (file: string) => {
      vi.mocked(matchFiles).mockReturnValue([file]);
      return getValidateJson(
        {
          files: { gtJson: { parsingFlags: {} } },
          parsingOptions,
        } as Parameters<typeof getValidateJson>[0],
        Libraries.GT_NEXT,
        [file]
      );
    };
    const parseError = {
      level: 'error',
      message: expect.stringMatching(/^File could not be parsed\./),
    };

    // Babel gives a syntax error a location, and a scope it cannot build none.
    test.each([
      ['a syntax error', UNFINISHED],
      ['a duplicate declaration', "import { a } from './a';\nconst a = 1;"],
    ])('is an error in gt validate, under the file: %s', async (name, code) => {
      const file = path.join(
        projectDir,
        `broken-${name.replaceAll(' ', '-')}.ts`
      );
      fs.writeFileSync(file, `import { t } from 'gt-i18n';\n${code}`);

      expect(await validate(file)).toEqual({ [file]: [parseError] });
    });

    // As gt generate --check fails for every file the scan could not read.
    test.each([
      [
        'a function a tag is passed to',
        `import { useGT } from 'gt-next';
import { labels } from './lib';
export function Page() {
  const t = useGT();
  return labels(t);
}`,
        'export const labels = (t: (s: TemplateStringsArray) => string) => t`Label`;',
      ],
      [
        'a function in <Derive>',
        `import { T, Derive } from 'gt-next';
import { getName } from './lib';
export const Page = () => <T>Hello <Derive>{getName()}</Derive></T>;`,
        "export const getName = () => 'Ada';",
      ],
      [
        'a function in derive()',
        `import { T, derive } from 'gt-next';
import { getTone } from './lib';
export const Page = () => <T context={derive(getTone())}>Hello</T>;`,
        "export function getTone() {\n  return 'formal';\n}",
      ],
      [
        'a function that a derive() function calls',
        `import { T, derive } from 'gt-next';
import { getTone } from './lib';
function getLocalTone() {
  return getTone();
}
export const Page = () => <T context={derive(getLocalTone())}>Hello</T>;`,
        "export function getTone() {\n  return 'formal';\n}",
      ],
      [
        'an object in derive()',
        `import { T, derive } from 'gt-next';
import { TONES } from './lib';
export const Page = ({ kind }: { kind: 'a' | 'b' }) => (
  <T context={derive(TONES[kind])}>Hello</T>
);`,
        "export const TONES = { a: 'warm', b: 'cool' };",
      ],
    ])(
      'is an error in gt validate, once, when reached through %s',
      async (name, page, lib) => {
        const dir = path.join(projectDir, name.replaceAll(/\W/g, '-'));
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, 'lib.ts'), `${lib}\n${UNFINISHED}`);
        const file = path.join(dir, 'page.tsx');
        fs.writeFileSync(file, page);

        const result = await validate(file);

        expect(
          result[path.join(fs.realpathSync(dir), 'lib.ts')]?.filter(
            ({ level }) => level === 'error'
          )
        ).toEqual([parseError]);
      }
    );

    test('is an error in gt validate when it is the JSON dictionary of a whole-project run', async () => {
      const dictionary = path.join(projectDir, 'dictionary.json');
      fs.writeFileSync(dictionary, '{ "a": ');
      vi.mocked(matchFiles).mockReturnValue([]);

      expect(
        await getValidateJson(
          {
            dictionary,
            files: { gtJson: { parsingFlags: {} } },
            parsingOptions,
          } as Parameters<typeof getValidateJson>[0],
          Libraries.GT_NEXT
        )
      ).toEqual({ [dictionary]: [parseError] });
    });

    test('is not one when its text names no GT package, since it holds no message', async () => {
      const skippedFiles: string[] = [];
      await scanCode('broken-plain.ts', UNFINISHED, skippedFiles);

      expect(skippedFiles).toEqual([]);
    });

    test('is a skipped file with auto JSX injection, whatever it names', async () => {
      const skippedFiles: string[] = [];
      const logged = vi.spyOn(logger, 'error').mockImplementation(() => {});
      const file = path.join(projectDir, 'broken-plain.ts');
      vi.mocked(matchFiles).mockReturnValue([file]);
      await createInlineUpdates(
        Libraries.GT_NEXT,
        false,
        undefined,
        { enableAutoJsxInjection: true } as ResolvedGTParsingFlags,
        parsingOptions,
        skippedFiles,
        undefined,
        undefined
      );

      expect(skippedFiles).toEqual([file]);
      logged.mockRestore();
    });
  });
});

describe('a helper given differently configured translation functions', () => {
  const FIXTURES = path.join(__dirname, '__fixtures__/mixed-callbacks');
  const entries = async (...files: string[]) => {
    const result = await scan(
      Libraries.GT_NEXT,
      files.map((file) => path.join(FIXTURES, file))
    );
    return result.updates
      .map((update) => [update.source, update.metadata.context ?? null])
      .sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  };

  // A tag with options and one without each read the helper, whichever file is scanned first.
  test.each([
    [['withGT.tsx', 'withContext.tsx']],
    [['withContext.tsx', 'withGT.tsx']],
  ])('is extracted once per configuration, scanning %j', async (files) => {
    expect(await entries(...files)).toEqual([
      ['Book', 'noun'],
      ['Book', null],
    ]);
  });
});

describe('choosing threads', () => {
  const scanWith = (parsingFlags: Partial<ResolvedGTParsingFlags>) => {
    vi.mocked(scanThreads).mockReturnValueOnce(2);
    vi.mocked(scanFilesInThreads).mockClear();
    vi.mocked(matchFiles).mockReturnValue([
      path.join(__dirname, '__fixtures__/entry-points/page.tsx'),
    ]);
    return createInlineUpdates(
      Libraries.GT_NEXT,
      false,
      undefined,
      parsingFlags as ResolvedGTParsingFlags,
      parsingOptions,
      [],
      undefined,
      undefined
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

describe('files with TypeScript decorators', () => {
  const fixture = (file: string) =>
    path.join(__dirname, '__fixtures__/decorators', file);

  test('are scanned, as are the decorated files they import from', async () => {
    const result = await scan(Libraries.GT_NEXT, [
      fixture('controller.ts'),
      fixture('page.tsx'),
    ]);

    expect(result.warnings).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(
      result.updates.map((update) => [
        update.source,
        update.metadata.context ?? null,
      ])
    ).toEqual([
      ['Inbox', null],
      ['Opened', null],
      ['We went to the beach today', null],
      ['We went to the park today', null],
      ['Label from a file with a decorated class', null],
      [['Hello ', { t: 'Derive', i: 1, c: 'the boy' }, ', welcome.'], null],
      [['Hello ', { t: 'Derive', i: 1, c: 'the girl' }, ', welcome.'], null],
      ['Imported', 'formal'],
      ['Imported', 'casual'],
      ['Local', 'formal'],
      ['Local', 'casual'],
      ['Object', 'warm'],
      ['Object', 'cool'],
    ]);
  });
});

describe('gt-node in a React project', () => {
  test.each([
    Libraries.GT_NEXT,
    Libraries.GT_REACT,
    Libraries.GT_TANSTACK_START,
  ])('%s extracts gt-node messages', async (pkg) => {
    const result = await scan(pkg, [
      path.join(__dirname, '__fixtures__/gt-node/inviteEmail.ts'),
    ]);

    expect(result.updates.map((update) => update.source)).toEqual([
      ['You are invited to ', ['groupName']],
    ]);
  });
});
