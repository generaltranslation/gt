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

describe('gt generate with real source files', () => {
  let projectRoot: string;
  const read = (file: string) =>
    JSON.parse(fs.readFileSync(path.join(projectRoot, file), 'utf8'));
  const run = (...args: string[]) => {
    const program = new Command().exitOverride();
    new InlineCLI(program, 'gt-react').init();
    return program.parseAsync(['generate', ...args], { from: 'user' });
  };
  beforeEach(() => {
    projectRoot = fs.mkdtempSync(path.join(tmpdir(), 'gt-generate-'));
  });
  afterEach(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  });

  function useReactProject(includeSourceCodeContext: boolean) {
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

  it.each([
    ['a', 'b'],
    ['b', 'a'],
  ])('checks all IDs on a shared hash (%s then %s)', async (first, second) => {
    const original = process.cwd();
    try {
      useReactProject(false);
      fs.writeFileSync(
        'src/App.tsx',
        `import { T } from 'gt-react';
        export const Page = () => <>
          <T id="${first}">Save</T><T id="${second}">Save</T>
          <T id="b">Cancel</T>
        </>;`
      );
      const generate = (...flags: string[]) =>
        run('--source-only', '--metadata', ...flags);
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
