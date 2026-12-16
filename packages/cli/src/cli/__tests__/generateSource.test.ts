import { Command } from 'commander';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Updates } from 'generaltranslation';
import { hashSource } from 'generaltranslation/id';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Settings } from '../../types/index.js';

vi.mock('../../config/generateSettings.js', { spy: true });
vi.mock('../../translation/stage.js', { spy: true });
vi.mock('../../console/logging.js', () => ({
  displayHeader: vi.fn(),
  setBannerAnimation: vi.fn(),
  exitSync: vi.fn((code: number) => {
    throw new Error(`exit ${code}`);
  }),
  logErrorAndExit: vi.fn((message: string) => {
    throw new Error(message);
  }),
}));
vi.mock('../../console/logger.js', () => ({
  logger: new Proxy({}, { get: () => () => {} }),
}));

import { generateSettings } from '../../config/generateSettings.js';
import { aggregateInlineTranslations } from '../../translation/stage.js';
import { InlineCLI } from '../inline.js';

const updates: Updates = [
  {
    dataFormat: 'JSX',
    source: 'Welcome back',
    metadata: {
      hash: 'welcome-hash',
      id: 'home.welcome',
      context: 'greeting on the home page',
      maxChars: 20,
      filePaths: ['src/b.tsx', path.resolve('src/a.tsx'), 'src/a.tsx'],
      sourceCode: { [path.resolve('src/a.tsx')]: [] },
    },
  },
  {
    dataFormat: 'ICU',
    source: 'Save',
    metadata: { hash: 'save-hash', requiresReview: true },
  },
  {
    dataFormat: 'ICU',
    source: 'Cancel',
    metadata: { hash: 'cancel-hash', id: 'nav.cancel', requiresReview: false },
  },
  {
    dataFormat: 'ICU',
    source: 'Cancel',
    metadata: {
      hash: 'cancel-hash',
      id: 'modal.cancel',
      filePaths: [path.resolve('src/modal.tsx')],
      sourceCode: {
        [path.resolve('src/modal.tsx')]: [
          { before: '', target: 'Cancel', after: '' },
        ],
      },
    },
  },
  { dataFormat: 'ICU', source: 'No hash', metadata: {} },
];

describe('gt generate', () => {
  let projectRoot: string;
  const sourceCatalog = {
    'welcome-hash': 'Welcome back',
    'save-hash': 'Save',
    'cancel-hash': 'Cancel',
  };
  const read = (file: string) =>
    JSON.parse(fs.readFileSync(path.join(projectRoot, file), 'utf8'));
  const run = (...args: string[]) => {
    const program = new Command().exitOverride();
    new InlineCLI(program, 'gt-react').init();
    return program.parseAsync(['generate', ...args], { from: 'user' });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    projectRoot = fs.mkdtempSync(path.join(tmpdir(), 'gt-generate-'));
    fs.mkdirSync(path.join(projectRoot, 'translations'));
    fs.writeFileSync(
      path.join(projectRoot, 'translations/fr.json'),
      JSON.stringify({ 'welcome-hash': 'Bon retour', stale: 'Ancien' })
    );
    vi.mocked(generateSettings).mockResolvedValue({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      files: {
        placeholderPaths: {
          gt: path.join(projectRoot, 'translations/[locale].json'),
        },
      },
    } as unknown as Settings);
    vi.mocked(aggregateInlineTranslations).mockResolvedValue({
      updates: structuredClone(updates),
      saveExtractionCache: vi.fn(),
    });
  });

  afterEach(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  });

  it('fills target locale files with source entries by default', async () => {
    await run();

    expect(read('translations/en.json')).toEqual(sourceCatalog);
    expect(read('translations/fr.json')).toEqual({
      ...sourceCatalog,
      'welcome-hash': 'Bon retour',
    });
  });

  it('leaves target locale files unchanged with --source-only', async () => {
    const target = fs.readFileSync(
      path.join(projectRoot, 'translations/fr.json'),
      'utf8'
    );

    await run('--source-only');

    expect(read('translations/en.json')).toEqual(sourceCatalog);
    expect(
      fs.readFileSync(path.join(projectRoot, 'translations/fr.json'), 'utf8')
    ).toBe(target);
  });

  it('writes entry metadata keyed by source hash with --metadata', async () => {
    const metadataPath = path.join(projectRoot, 'out/metadata.json');

    await run('--source-only', '--metadata', metadataPath);

    expect(read('out/metadata.json')).toEqual({
      'welcome-hash': {
        dataFormat: 'JSX',
        id: 'home.welcome',
        context: 'greeting on the home page',
        maxChars: 20,
        filePaths: ['src/a.tsx', 'src/b.tsx'],
        sourceCode: { 'src/a.tsx': [] },
      },
      'save-hash': { dataFormat: 'ICU', requiresReview: true },
      'cancel-hash': {
        dataFormat: 'ICU',
        id: 'modal.cancel',
        ids: ['modal.cancel', 'nav.cancel'],
        filePaths: ['src/modal.tsx'],
        sourceCode: {
          'src/modal.tsx': [{ before: '', target: 'Cancel', after: '' }],
        },
      },
    });
    expect(Object.keys(read('out/metadata.json'))).toEqual(
      Object.keys(read('translations/en.json'))
    );
  });

  function useReactProject(includeSourceCodeContext: boolean) {
    vi.mocked(generateSettings).mockReset();
    vi.mocked(aggregateInlineTranslations).mockReset();
    process.chdir(projectRoot);
    fs.mkdirSync('src');
    fs.writeFileSync(
      'gt.config.json',
      JSON.stringify({
        defaultLocale: 'en',
        locales: ['fr'],
        requiresReview: true,
        files: {
          gt: {
            output: 'translations/[locale].json',
            parsingFlags: { includeSourceCodeContext },
          },
        },
      })
    );
  }

  it('combines dictionary and JSX IDs and respects inherited review across cached scans', async () => {
    const original = process.cwd();
    try {
      useReactProject(false);
      const generate = (...args: string[]) =>
        run('--source-only', '--metadata', '--extraction-cache', ...args);
      const site = (id: string, optOut: boolean) =>
        `import { T } from 'gt-react'; export const App = () => <T id="${id}" ${optOut ? 'requiresReview={false}' : ''}>Save</T>;`;
      const save = hashSource({ dataFormat: 'JSX', source: 'Save' });
      const close = hashSource({ dataFormat: 'ICU', source: 'Close' });
      const metadataFile = 'translations/en.metadata.json';
      for (const reversed of [false, true]) {
        fs.writeFileSync(
          'dictionary.json',
          JSON.stringify(
            reversed
              ? { 'a.close': 'Close', 'z.close': 'Close' }
              : { 'z.close': 'Close', 'a.close': 'Close' }
          )
        );
        fs.writeFileSync(
          'src/a.tsx',
          reversed ? site('a.save', false) : site('z.save', true)
        );
        fs.writeFileSync(
          'src/b.tsx',
          reversed ? site('z.save', true) : site('a.save', false)
        );
        await generate();
        expect(read(metadataFile)).toEqual({
          [save]: {
            dataFormat: 'JSX',
            id: 'a.save',
            ids: ['a.save', 'z.save'],
            filePaths: ['src/a.tsx', 'src/b.tsx'],
          },
          [close]: {
            dataFormat: 'ICU',
            id: 'a.close',
            ids: ['a.close', 'z.close'],
            filePaths: ['dictionary.json'],
          },
        });
        await generate('--check');
      }
      fs.writeFileSync('src/a.tsx', site('z.save', true));
      await generate();
      expect(read(metadataFile)[save]).toEqual({
        dataFormat: 'JSX',
        id: 'z.save',
        requiresReview: false,
        filePaths: ['src/a.tsx', 'src/b.tsx'],
      });
      await generate('--check');
    } finally {
      process.chdir(original);
    }
  });

  it('preserves shared locations and review settings from a skipped file until a full scan', async () => {
    const original = process.cwd();
    try {
      useReactProject(true);
      const generate = (...args: string[]) =>
        run('--source-only', '--metadata', ...args);
      const save = hashSource({ dataFormat: 'JSX', source: 'Save' });
      const entry = () => read('translations/en.metadata.json')[save];
      const page = `import { T } from 'gt-react'; export const Page = () => `;
      fs.writeFileSync(
        'src/a.tsx',
        page + '<T id="a" requiresReview={false}>Save</T>;'
      );
      fs.writeFileSync('src/b.tsx', page + '<T id="b">Save</T>;');
      await generate();
      const saved = entry();
      expect(Object.keys(saved.sourceCode)).toEqual(['src/a.tsx', 'src/b.tsx']);
      fs.writeFileSync('src/b.tsx', page + '<T');
      await generate();
      expect(entry()).toEqual(saved);
      await generate('--ignore-errors');
      expect(entry()).toEqual({
        dataFormat: 'JSX',
        id: 'a',
        requiresReview: false,
        filePaths: ['src/a.tsx'],
        sourceCode: { 'src/a.tsx': saved.sourceCode['src/a.tsx'] },
      });
    } finally {
      process.chdir(original);
    }
  });

  it('checks Python metadata from a different checkout', async () => {
    vi.mocked(generateSettings).mockReset();
    vi.mocked(aggregateInlineTranslations).mockReset();
    const original = process.cwd();
    const first = path.join(projectRoot, 'first');
    const second = path.join(projectRoot, 'second');
    fs.mkdirSync(first);
    fs.writeFileSync(
      path.join(first, 'app.py'),
      'from gt_flask import t\nt("Save", _id="z")\nt("Save", _id="a")\n'
    );
    fs.writeFileSync(
      path.join(first, 'gt.config.json'),
      JSON.stringify({
        defaultLocale: 'en',
        locales: ['fr'],
        files: { gt: { output: 'translations/[locale].json' } },
      })
    );
    const generate = async (cwd: string, ...flags: string[]) => {
      process.chdir(cwd);
      const program = new Command().exitOverride();
      new InlineCLI(program, 'gt-flask').init();
      await program.parseAsync(
        ['generate', '--source-only', '--metadata', ...flags],
        { from: 'user' }
      );
    };
    try {
      await generate(first);
      expect(
        Object.values(read('first/translations/en.metadata.json'))
      ).toEqual([
        { dataFormat: 'ICU', id: 'a', ids: ['a', 'z'], filePaths: ['app.py'] },
      ]);
      fs.cpSync(first, second, { recursive: true });
      await generate(second, '--check');
    } finally {
      process.chdir(original);
    }
  });

  it('writes metadata next to the source file when --metadata has no path', async () => {
    await run('--source-only', '--metadata');

    expect(Object.keys(read('translations/en.metadata.json'))).toEqual(
      Object.keys(sourceCatalog)
    );
  });

  it('includes metadata in --check and --dry-run while ignoring target contents with --source-only', async () => {
    const target = path.join(projectRoot, 'translations/fr.json');
    const metadata = path.join(projectRoot, 'translations/en.metadata.json');
    fs.writeFileSync(target, 'unreadable');
    await run('--source-only');
    await run('--source-only', '--metadata', '--dry-run');
    expect(fs.existsSync(metadata)).toBe(false);

    await run('--source-only', '--metadata');
    await run('--source-only', '--metadata', '--check');
    fs.writeFileSync(metadata, '{}');
    await expect(run('--source-only', '--metadata', '--check')).rejects.toThrow(
      'exit 1'
    );
    expect(read('translations/en.metadata.json')).toEqual({});
    expect(fs.readFileSync(target, 'utf8')).toBe('unreadable');
  });

  it('retains saved metadata on a partial scan and prunes it with --ignore-errors', async () => {
    await run('--metadata');
    expect(read('translations/fr.json')).toEqual({
      ...sourceCatalog,
      'welcome-hash': 'Bon retour',
    });
    const saved = read('translations/en.metadata.json');
    vi.mocked(aggregateInlineTranslations).mockImplementation(
      async (_options, _settings, _library, skipped) => {
        skipped?.push('src/a.tsx');
        return { updates: updates.slice(1), saveExtractionCache: vi.fn() };
      }
    );

    await run('--source-only', '--metadata');
    expect(read('translations/en.metadata.json')).toEqual(saved);
    await run('--source-only', '--metadata', '--ignore-errors');
    expect(read('translations/en.metadata.json')).toEqual({
      'save-hash': saved['save-hash'],
      'cancel-hash': saved['cancel-hash'],
    });
  });

  it('rejects unreadable metadata before writing any catalogs', async () => {
    fs.writeFileSync(
      path.join(projectRoot, 'translations/en.metadata.json'),
      '{'
    );
    await expect(run('--metadata')).rejects.toThrow('exit 1');
    expect(fs.existsSync(path.join(projectRoot, 'translations/en.json'))).toBe(
      false
    );
    expect(read('translations/fr.json')).toEqual({
      'welcome-hash': 'Bon retour',
      stale: 'Ancien',
    });
  });

  it('refuses to write a source file hard-linked to a skipped target', async () => {
    const target = path.join(projectRoot, 'translations/fr.json');
    const source = path.join(projectRoot, 'translations/en.json');
    const saved = fs.readFileSync(target, 'utf8');
    fs.linkSync(target, source);
    await expect(run('--source-only')).rejects.toThrow(
      'without changing a target locale file'
    );
    expect(aggregateInlineTranslations).not.toHaveBeenCalled();
    expect(fs.readFileSync(target, 'utf8')).toBe(saved);
  });

  describe('rejects a --metadata path that is a locale file', () => {
    const originalCwd = process.cwd();
    beforeEach(() => process.chdir(projectRoot));
    afterEach(() => process.chdir(originalCwd));
    const link = (target: string, alias: string) =>
      fs.symlinkSync(path.resolve(target), path.resolve(alias), 'junction');
    const french = '{"welcome-hash":"Bon retour","stale":"Ancien"}';
    const expectRejectedBeforeWriting = async (...args: string[]) => {
      await expect(run(...args)).rejects.toThrow(
        '--metadata path conflicts with a locale file'
      );
      expect(aggregateInlineTranslations).not.toHaveBeenCalled();
      expect(fs.existsSync('translations/en.json')).toBe(false);
    };

    it.each([
      ['the target file', 'translations/fr.json', () => {}],
      ['the source file', 'translations/en.json', () => {}],
      [
        'a target reached through a symlinked directory',
        'linked/fr.json',
        () => link('translations', 'linked'),
      ],
      [
        'a target reached through .. after a missing directory',
        'translations/scratch/../fr.json',
        () => {},
      ],
      [
        'a hard link to the target',
        'hard.json',
        () => fs.linkSync('translations/fr.json', 'hard.json'),
      ],
    ])('%s', async (_name, metadataPath, setup) => {
      fs.writeFileSync('translations/fr.json', french);
      setup();

      await expectRejectedBeforeWriting(
        '--source-only',
        '--metadata',
        metadataPath
      );

      expect(fs.readFileSync('translations/fr.json', 'utf8')).toBe(french);
    });

    it('the target file when target files are merged', async () => {
      fs.writeFileSync('translations/fr.json', french);

      await expectRejectedBeforeWriting('--metadata', 'translations/fr.json');

      expect(fs.readFileSync('translations/fr.json', 'utf8')).toBe(french);
    });

    it.each([
      'translations/fr.json',
      'linked/fr.json',
      'missing/../linked/en.json',
      'missing/../linked/fr.json',
    ])('a path to an uncreated catalog through %s', async (metadataPath) => {
      fs.rmSync('translations/fr.json');
      link('translations', 'linked');

      await expectRejectedBeforeWriting(
        '--source-only',
        '--metadata',
        metadataPath
      );

      expect(fs.existsSync('translations/fr.json')).toBe(false);
    });

    it.each([
      'translations/en.json/metadata.json',
      'translations/fr.json/metadata.json',
      'translations',
    ])('refuses to use an output as a directory (%s)', async (metadataPath) => {
      fs.rmSync('translations/fr.json');
      await expectRejectedBeforeWriting(
        '--source-only',
        '--metadata',
        metadataPath
      );
      expect(fs.existsSync('translations/fr.json')).toBe(false);
    });

    it.each(['EN', 'FR'])(
      'checks the filesystem before allowing a missing catalog under another casing (%s)',
      async (locale) => {
        fs.rmSync('translations/fr.json');
        const metadataPath = `translations/${locale}.json`;
        if (fs.existsSync('TRANSLATIONS')) {
          await expectRejectedBeforeWriting(
            '--source-only',
            '--metadata',
            metadataPath
          );
        } else {
          await run('--source-only', '--metadata', metadataPath);
          expect(read('translations/en.json')).toEqual(sourceCatalog);
          expect(Object.keys(read(metadataPath))).toEqual(
            Object.keys(sourceCatalog)
          );
        }
        expect(fs.existsSync('translations/fr.json')).toBe(false);
      }
    );

    it('rejects the extraction cache as a metadata destination', async () => {
      await expect(
        run('--extraction-cache', '--metadata', 'gt-lock.json')
      ).rejects.toThrow('project lockfile');
      expect(aggregateInlineTranslations).not.toHaveBeenCalled();
      expect(fs.existsSync('gt-lock.json')).toBe(false);
    });

    it.skipIf(process.platform === 'win32')(
      'a dangling file symlink to a source file this run would create',
      async () => {
        fs.symlinkSync(path.resolve('translations/en.json'), 'meta.json');

        await expectRejectedBeforeWriting(
          '--source-only',
          '--metadata',
          'meta.json'
        );
      }
    );

    it('a source file in a directory this run would create', async () => {
      vi.mocked(generateSettings).mockResolvedValue({
        defaultLocale: 'en',
        locales: ['en', 'fr'],
        files: {
          placeholderPaths: { gt: 'translations/generated/[locale].json' },
        },
      } as unknown as Settings);
      link('translations', 'linked');

      await expectRejectedBeforeWriting(
        '--source-only',
        '--metadata',
        'linked/generated/en.json'
      );

      expect(fs.existsSync('translations/generated')).toBe(false);
    });

    // Windows collapses `current/..` before following the junction, so there the path is the catalog.
    it.skipIf(process.platform === 'win32')(
      'but accepts a path that only spells like one before symlinks resolve',
      async () => {
        fs.writeFileSync('translations/fr.json', french);
        fs.mkdirSync('elsewhere/batch', { recursive: true });
        link('translations', 'linked');
        link('elsewhere/batch', 'translations/current');

        await run('--source-only', '--metadata', 'linked/current/../fr.json');

        expect(fs.readFileSync('translations/fr.json', 'utf8')).toBe(french);
        expect(Object.keys(read('elsewhere/fr.json'))).toEqual(
          Object.keys(sourceCatalog)
        );
      }
    );
  });

  it.each([
    ['public/_gt', () => {}],
    ['Public/_gt', () => {}],
    [
      'shared/..gt',
      () => {
        fs.mkdirSync(path.join(projectRoot, 'shared/..gt'), {
          recursive: true,
        });
        fs.symlinkSync(
          path.join(projectRoot, 'shared'),
          path.join(projectRoot, 'public'),
          'junction'
        );
      },
    ],
    [
      'i18n',
      () => {
        fs.mkdirSync(path.join(projectRoot, 'public/_gt'), { recursive: true });
        fs.symlinkSync(
          path.join(projectRoot, 'public/_gt'),
          path.join(projectRoot, 'i18n'),
          'junction'
        );
      },
    ],
  ])(
    'refuses bare --metadata with source code snippets under public/ %s',
    async (output, setup) => {
      setup();
      vi.mocked(generateSettings).mockResolvedValue({
        defaultLocale: 'en',
        locales: ['en', 'fr'],
        files: {
          placeholderPaths: {
            gt: path.join(projectRoot, output, '[locale].json'),
          },
          gtJson: { parsingFlags: { includeSourceCodeContext: true } },
        },
      } as unknown as Settings);
      const originalCwd = process.cwd();
      process.chdir(projectRoot);

      try {
        await expect(run('--source-only', '--metadata')).rejects.toThrow(
          'publicly served directory'
        );
      } finally {
        process.chdir(originalCwd);
      }
      expect(aggregateInlineTranslations).not.toHaveBeenCalled();
      expect(fs.existsSync(path.join(projectRoot, output, 'en.json'))).toBe(
        false
      );
      expect(
        fs.existsSync(path.join(projectRoot, output, 'en.metadata.json'))
      ).toBe(false);
    }
  );

  it.each([
    ['translations/[locale]', 'translations/en.metadata.json'],
    ['translations/[locale].JSON', 'translations/en.metadata.json'],
  ])(
    'writes the default metadata file for output %s to %s',
    async (output, expected) => {
      vi.mocked(generateSettings).mockResolvedValue({
        defaultLocale: 'en',
        locales: ['en', 'fr'],
        files: { placeholderPaths: { gt: path.join(projectRoot, output) } },
      } as unknown as Settings);

      await run('--source-only', '--metadata');

      expect(Object.keys(read(expected))).toEqual(Object.keys(sourceCatalog));
    }
  );

  it.each([['--source-only'], ['--metadata', 'out/metadata.json']])(
    'fails %s when files.gt.output is not set',
    async (...args) => {
      vi.mocked(generateSettings).mockResolvedValue({
        defaultLocale: 'en',
        locales: ['en', 'fr'],
        files: { placeholderPaths: {} },
      } as unknown as Settings);

      await expect(run(...args)).rejects.toThrow('files.gt.output');
      expect(aggregateInlineTranslations).not.toHaveBeenCalled();
    }
  );
});
