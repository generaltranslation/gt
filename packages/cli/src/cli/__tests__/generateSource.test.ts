import { Command } from 'commander';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { hashSource } from 'generaltranslation/id';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

import { InlineCLI } from '../inline.js';
import { generateSettings } from '../../config/generateSettings.js';
import { collectFiles } from '../../formats/files/collectFiles.js';
import { EXTRACTION_CACHE_KEY } from '../../fs/config/downloadedVersions.js';
import type { TranslateFlags } from '../../types/index.js';
import type { InlineLibrary } from '../../types/libraries.js';

describe('gt generate with real source files', () => {
  let projectRoot: string;
  const read = (file: string) =>
    JSON.parse(fs.readFileSync(path.join(projectRoot, file), 'utf8'));
  const run = (library: InlineLibrary, ...args: string[]) => {
    const program = new Command().exitOverride();
    new InlineCLI(program, library).init();
    return program.parseAsync(
      ['generate', '--source-only', '--metadata', ...args],
      { from: 'user' }
    );
  };
  beforeEach(() => {
    projectRoot = fs.mkdtempSync(path.join(tmpdir(), 'gt-generate-'));
  });
  afterEach(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  });

  function useProject(includeSourceCodeContext: boolean) {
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
      useProject(false);
      const generate = (...args: string[]) =>
        run('gt-react', '--extraction-cache', ...args);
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
      useProject(true);
      const generate = (...args: string[]) => run('gt-react', ...args);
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

  it.each([
    ['configured', 'messages.json', ['messages.json']],
    ['flag', 'input.json', ['input.json', '--dictionary', 'input.json']],
    ['discovered', 'dictionary.json', ['dictionary.json']],
    ['discovered under src', 'src/dictionary.json', ['src/dictionary.json']],
    ['hard-linked', 'messages.json', ['alias.json']],
    ['default companion', 'translations/en.metadata.json', []],
  ] as const)(
    'rejects metadata over the %s dictionary before writing',
    async (mode, file, flags) => {
      const original = process.cwd();
      try {
        useProject(false);
        fs.mkdirSync('translations');
        const config = read('gt.config.json');
        if (
          mode === 'configured' ||
          mode === 'hard-linked' ||
          mode === 'default companion'
        ) {
          config.dictionary = file;
        } else if (mode === 'flag') {
          config.dictionary = 'other.json';
        }
        fs.writeFileSync('gt.config.json', JSON.stringify(config));
        const saved = '{"save":"Save"}';
        fs.writeFileSync(file, saved);
        if (mode === 'hard-linked') fs.linkSync(file, 'alias.json');
        await expect(
          run('gt-react', ...flags, '--extraction-cache')
        ).rejects.toThrow('--metadata path conflicts with a project input');
        expect(fs.readFileSync(file, 'utf8')).toBe(saved);
        expect(fs.existsSync('translations/en.json')).toBe(false);
        expect(fs.existsSync('gt-lock.json')).toBe(false);
      } finally {
        process.chdir(original);
      }
    }
  );

  it.each([
    ['gt.config.json', []],
    ['package.json', []],
    ['tsconfig.json', []],
    ['custom.json', ['--tsconfig', 'custom.json']],
  ] as const)(
    'protects the project input %s from metadata writes',
    async (file, flags) => {
      const original = process.cwd();
      try {
        useProject(false);
        if (file !== 'gt.config.json') fs.writeFileSync(file, '{}');
        const saved = fs.readFileSync(file, 'utf8');
        await expect(run('gt-react', file, ...flags)).rejects.toThrow(
          '--metadata path conflicts with a project input'
        );
        expect(fs.readFileSync(file, 'utf8')).toBe(saved);
        expect(fs.existsSync('translations/en.json')).toBe(false);
      } finally {
        process.chdir(original);
      }
    }
  );

  it('protects the JSON dictionary that loadJSON resolves through a parent segment', async () => {
    const original = process.cwd();
    try {
      useProject(false);
      fs.mkdirSync('other/dir', { recursive: true });
      fs.symlinkSync(path.resolve('other/dir'), 'linked', 'junction');
      fs.writeFileSync('messages.json', '{"save":"Save"}');
      fs.writeFileSync('other/messages.json', '{"other":"Other"}');
      const dictionary = 'linked/../messages.json';
      await expect(
        run('gt-react', 'messages.json', '--dictionary', dictionary)
      ).rejects.toThrow('conflicts with a project input');
      expect(fs.readFileSync('messages.json', 'utf8')).toBe('{"save":"Save"}');
      expect(fs.readFileSync('other/messages.json', 'utf8')).toBe(
        '{"other":"Other"}'
      );
      expect(fs.existsSync('translations/en.json')).toBe(false);
      await run('gt-react', 'tooling/meta.json', '--dictionary', dictionary);
      expect(Object.values(read('tooling/meta.json'))).toEqual([
        { dataFormat: 'ICU', id: 'save', filePaths: ['messages.json'] },
      ]);
    } finally {
      process.chdir(original);
    }
  });

  it.each(['dictionary.json', 'src/dictionary.json'])(
    'refuses to create a dictionary through --metadata %s',
    async (file) => {
      const original = process.cwd();
      try {
        useProject(false);
        await expect(run('gt-react', file)).rejects.toThrow(
          'conflicts with a project input'
        );
        expect(fs.existsSync(file)).toBe(false);
        expect(fs.existsSync('translations/en.json')).toBe(false);
      } finally {
        process.chdir(original);
      }
    }
  );

  it('uses a separate metadata path alongside the selected dictionary', async () => {
    const original = process.cwd();
    try {
      useProject(false);
      const dictionary = '{"save":"Save"}';
      fs.writeFileSync('input.json', dictionary);
      const generate = (...flags: string[]) =>
        run(
          'gt-react',
          'tooling/output.json',
          '--dictionary',
          'input.json',
          ...flags
        );
      await generate();
      await generate('--check');
      expect(Object.values(read('tooling/output.json'))).toEqual([
        { dataFormat: 'ICU', id: 'save', filePaths: ['input.json'] },
      ]);
      expect(fs.readFileSync('input.json', 'utf8')).toBe(dictionary);
    } finally {
      process.chdir(original);
    }
  });

  it.each([
    ['messages/en.json', undefined],
    ['messages/en.metadata.json', undefined],
    ['messages/fr.json', undefined],
    ['messages/bundle-fr.json', 'bundle-[locale].json'],
  ])(
    'protects the configured translation file %s from metadata writes',
    async (file, transform) => {
      const original = process.cwd();
      try {
        useProject(false);
        const config = read('gt.config.json');
        config.files.json = { include: ['messages/[locale].json'], transform };
        fs.writeFileSync('gt.config.json', JSON.stringify(config));
        fs.mkdirSync('messages');
        fs.writeFileSync('messages/en.json', '{"button":"Save"}');
        const saved =
          file === 'messages/en.json'
            ? '{"button":"Save"}'
            : '{"button":"Garder"}';
        fs.writeFileSync(file, saved);
        await expect(run('gt-react', file)).rejects.toThrow(
          '--metadata path conflicts with a locale file'
        );
        expect(fs.readFileSync(file, 'utf8')).toBe(saved);
        expect(fs.existsSync('translations/en.json')).toBe(false);
      } finally {
        process.chdir(original);
      }
    }
  );

  it.each(['en.metadata.yaml', 'en.metadata.yml'])(
    'protects the YAML companion %s',
    async (file) => {
      const original = process.cwd();
      try {
        useProject(false);
        const config = read('gt.config.json');
        config.files.yaml = { include: ['[locale].yaml'] };
        fs.writeFileSync('gt.config.json', JSON.stringify(config));
        fs.writeFileSync('en.yaml', 'save: Save');
        const saved = '{"save":{"context":"button"}}';
        fs.writeFileSync(file, saved);
        await expect(run('gt-react', file)).rejects.toThrow(
          'conflicts with a locale file'
        );
        expect(fs.readFileSync(file, 'utf8')).toBe(saved);
        expect(fs.existsSync('translations/en.json')).toBe(false);
      } finally {
        process.chdir(original);
      }
    }
  );

  it('protects a mapped target from a linked source even without --metadata', async () => {
    const original = process.cwd();
    try {
      useProject(false);
      const config = read('gt.config.json');
      config.files.json = {
        include: ['messages/[locale].json'],
        transform: 'bundle-[locale].json',
      };
      fs.writeFileSync('gt.config.json', JSON.stringify(config));
      fs.mkdirSync('messages');
      fs.mkdirSync('translations');
      fs.writeFileSync('messages/en.json', '{"save":"Save"}');
      const target = 'messages/bundle-fr.json';
      const saved = '{"save":"Garder"}';
      fs.writeFileSync(target, saved);
      fs.linkSync(target, 'translations/en.json');
      const program = new Command().exitOverride();
      new InlineCLI(program, 'gt-react').init();
      await expect(
        program.parseAsync(['generate', '--source-only'], { from: 'user' })
      ).rejects.toThrow('without changing a target locale file');
      expect(fs.readFileSync(target, 'utf8')).toBe(saved);
      expect(fs.existsSync('translations/fr.json')).toBe(false);
    } finally {
      process.chdir(original);
    }
  });

  it.each([false, true])(
    'keeps only current ID assignments and source hashes on a partial scan (cache %s)',
    async (cache) => {
      const original = process.cwd();
      try {
        useProject(false);
        const flags = cache ? ['--extraction-cache'] : [];
        const generate = () => run('gt-react', ...flags);
        const site = (id: string, value: string) =>
          `import { T } from 'gt-react'; export const App = () => <T id="${id}">${value}</T>;`;
        const hash = (source: string) =>
          hashSource({ dataFormat: 'JSX', source });
        const metadata = () => read('translations/en.metadata.json');
        fs.writeFileSync('src/a.tsx', site('save', 'Save'));
        fs.writeFileSync('src/b.tsx', site('cancel', 'Cancel'));
        await generate();

        fs.writeFileSync('src/a.tsx', site('save', 'Save changes'));
        fs.writeFileSync(
          'src/b.tsx',
          `import { T } from 'gt-react'; export const Broken = <T`
        );
        await generate();
        expect(metadata()).toEqual({
          [hash('Save')]: { dataFormat: 'JSX', filePaths: ['src/a.tsx'] },
          [hash('Save changes')]: {
            dataFormat: 'JSX',
            id: 'save',
            filePaths: ['src/a.tsx'],
          },
          [hash('Cancel')]: {
            dataFormat: 'JSX',
            id: 'cancel',
            filePaths: ['src/b.tsx'],
          },
        });

        fs.writeFileSync('src/b.tsx', site('cancel', 'Cancel'));
        const program = new Command().exitOverride();
        new InlineCLI(program, 'gt-react').init();
        await program.parseAsync(['generate', '--source-only', ...flags], {
          from: 'user',
        });
        fs.writeFileSync(
          'src/b.tsx',
          `import { T } from 'gt-react'; export const Broken = <T`
        );
        await generate();
        expect(Object.keys(metadata()).sort()).toEqual(
          [hash('Save changes'), hash('Cancel')].sort()
        );
      } finally {
        process.chdir(original);
      }
    }
  );

  it('omits paths and snippets for rejected IDs under --ignore-errors', async () => {
    const original = process.cwd();
    try {
      useProject(true);
      const page = `import { T } from 'gt-react'; export const Page = () => `;
      const valid = page + '<T id="a" requiresReview={false}>Save</T>;';
      fs.writeFileSync('src/a.tsx', valid);
      fs.writeFileSync('src/b.tsx', page + '<T id="b">Save</T>;');
      fs.writeFileSync('src/c.tsx', page + '<T id="b">Cancel</T>;');
      await run('gt-react', '--ignore-errors');
      expect(Object.values(read('translations/en.metadata.json'))).toEqual([
        {
          dataFormat: 'JSX',
          id: 'a',
          requiresReview: false,
          filePaths: ['src/a.tsx'],
          sourceCode: {
            'src/a.tsx': [{ before: '', target: valid, after: '' }],
          },
        },
      ]);
    } finally {
      process.chdir(original);
    }
  });

  it('checks Python metadata from a different checkout', async () => {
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
      await run('gt-flask', ...flags);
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

  it('counts an empty ID as an unnamed use when merging review settings', async () => {
    const original = process.cwd();
    try {
      useProject(false);
      const unnamed = '<T id="">Save</T>';
      const named = '<T id="save" requiresReview={false}>Save</T>';
      for (const sites of [unnamed + named, named + unnamed]) {
        fs.writeFileSync(
          'src/App.tsx',
          `import { T } from 'gt-react';
          export const Page = () => <>${sites}</>;`
        );
        await run('gt-react');
        expect(Object.values(read('translations/en.metadata.json'))).toEqual([
          { id: 'save', dataFormat: 'JSX', filePaths: ['src/App.tsx'] },
        ]);
      }
    } finally {
      process.chdir(original);
    }
  });

  it.each([false, true])(
    'matches uploaded and cached Svelte review versions (dictionary %s)',
    async (shared) => {
      const original = process.cwd();
      try {
        useProject(false);
        fs.writeFileSync(
          'src/App.ts',
          `import { msg } from 'gt-svelte'; export const save = msg('Save', { $requiresReview: false });`
        );
        if (shared) fs.writeFileSync('dictionary.json', '{"dict":"Save"}');
        const flags = { extractionCache: true } as TranslateFlags;
        const settings = await generateSettings(flags);
        const { files, saveExtractionCache } = await collectFiles(
          flags,
          settings,
          'gt-svelte'
        );
        const gt = files.find((file) => file.fileFormat === 'GTJSON');
        expect(gt?.formatMetadata).toEqual({
          [hashSource({ dataFormat: 'ICU', source: 'Save' })]:
            expect.objectContaining({ requires_review: shared }),
        });
        saveExtractionCache();
        expect(read('gt-lock.json')[EXTRACTION_CACHE_KEY].sourceVersionId).toBe(
          gt?.versionId
        );
      } finally {
        process.chdir(original);
      }
    }
  );

  it('keeps a Svelte opt-out after discarding the other ID in either order', async () => {
    const original = process.cwd();
    try {
      useProject(false);
      const components = [
        '<T id="a" requiresReview={false}>Save</T>',
        '<T id="b">Save</T>',
      ];
      const messages = [
        `msg('Note', { $id: 'note', $requiresReview: false });`,
        `msg('Note', { $id: 'discard' });`,
      ];
      for (let order = 0; order < 2; order++) {
        fs.writeFileSync(
          'src/App.svelte',
          `<script>import { T } from 'gt-svelte';</script>
          ${components.join('')}<T id="b">Cancel</T>`
        );
        fs.writeFileSync(
          'src/messages.ts',
          `import { msg } from 'gt-svelte';
          ${messages.join('')}msg('Cancel', { $id: 'discard' });`
        );
        await run('gt-svelte', '--ignore-errors');
        expect(read('translations/en.metadata.json')).toEqual({
          [hashSource({ dataFormat: 'JSX', source: 'Save' })]: {
            id: 'a',
            requiresReview: false,
            dataFormat: 'JSX',
            filePaths: ['src/App.svelte'],
          },
          [hashSource({ dataFormat: 'ICU', source: 'Note' })]: {
            id: 'note',
            requiresReview: false,
            dataFormat: 'ICU',
            filePaths: ['src/messages.ts'],
          },
        });
        components.reverse();
        messages.reverse();
      }
    } finally {
      process.chdir(original);
    }
  });

  it.each([
    ['a', 'b'],
    ['b', 'a'],
  ])('checks all IDs on a shared hash (%s then %s)', async (first, second) => {
    const original = process.cwd();
    try {
      useProject(false);
      fs.writeFileSync(
        'src/App.tsx',
        `import { T } from 'gt-react';
        export const Page = () => <>
          <T id="${first}">Save</T><T id="${second}">Save</T>
          <T id="b">Cancel</T>
        </>;`
      );
      const generate = (...flags: string[]) => run('gt-react', ...flags);
      await expect(generate()).rejects.toThrow('same id');
      expect(fs.existsSync('translations/en.json')).toBe(false);
      await generate('--ignore-errors');
      expect(read('translations/en.metadata.json')).toEqual({
        [hashSource({ dataFormat: 'JSX', source: 'Save' })]: {
          id: 'a',
          dataFormat: 'JSX',
          filePaths: ['src/App.tsx'],
        },
      });
    } finally {
      process.chdir(original);
    }
  });
});
