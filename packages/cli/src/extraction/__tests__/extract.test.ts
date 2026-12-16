import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hashSource } from 'generaltranslation/id';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { extract, getValidateJson } from '../../functions.js';

describe('extract', () => {
  const cwd = process.cwd();
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-extract-'));
    process.chdir(root);
    fs.mkdirSync('src');
  });
  afterEach(() => {
    process.chdir(cwd);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('keeps each use of a shared hash and leaves local files untouched', async () => {
    const button = (id: string) => `import { T } from 'gt-next';
      export const Button = () => <T id="${id}" context="button" maxChars={12}>Save</T>;`;
    fs.writeFileSync('src/A.tsx', button('a'));
    fs.writeFileSync('src/B.tsx', button('b'));
    fs.writeFileSync('gt.config.json', '{"invalid":');
    fs.writeFileSync(
      'dictionary.ts',
      'throw Error("unexpected dictionary evaluation")'
    );
    fs.writeFileSync('gt-lock.json', '{"prior":true}');
    fs.mkdirSync('translations');
    fs.writeFileSync('translations/fr.json', '{"save":"Enregistrer"}');
    const snapshot = () =>
      fs
        .readdirSync('.', { recursive: true, encoding: 'utf8' })
        .filter((file) => fs.statSync(file).isFile())
        .map((file) => [file, fs.readFileSync(file, 'utf8')]);
    const before = snapshot();
    const result = await extract({ library: 'gt-next' });
    const content = {
      source: 'Save',
      dataFormat: 'JSX' as const,
      context: 'button',
      maxChars: 12,
    };
    const hash = hashSource(content);
    expect(result.entries).toHaveLength(2);
    expect(result.entries).toEqual(
      expect.arrayContaining([
        { ...content, hash, id: 'a', filePaths: ['src/A.tsx'] },
        { ...content, hash, id: 'b', filePaths: ['src/B.tsx'] },
      ])
    );
    expect(snapshot()).toEqual(before);
  });

  it('keeps the actual file path even if a JSX prop has the same name', async () => {
    fs.writeFileSync(
      'src/Page.jsx',
      `import { T } from 'gt-next';
      export const Page = () => <T filePaths="name">Save</T>;`
    );
    const { entries } = await extract({ library: 'gt-next' });
    expect(entries.map((entry) => entry.filePaths)).toEqual([['src/Page.jsx']]);
  });

  it('rejects a changed working directory and allows the next scan', async () => {
    const first = extract({ library: 'gt-next' });
    process.chdir('src');
    await expect(first).rejects.toThrow('working directory changed');
    expect((await extract({ library: 'gt-next' })).entries).toEqual([]);
  });

  it('returns tagged message trees and diagnostics from just the requested files', async () => {
    fs.writeFileSync(
      'src/Page.ts',
      `import { useGT, msg } from 'gt-next';
      export function Page(name: string) {
        const t = useGT();
        msg(dynamic);
        return t({ context: 'welcome' })\`Hello, \${{ name }}!\`;
      }`
    );
    fs.writeFileSync(
      'src/Broken.tsx',
      "import { T } from 'gt-next'; const page = <T>"
    );
    fs.writeFileSync(
      'src/Ignored.ts',
      "import { msg } from 'gt-next'; msg('Skip');"
    );
    const result = await extract({
      library: 'gt-next',
      src: ['src/**/*', '!src/Ignored.ts'],
    });
    expect(result.entries).toEqual([
      {
        source: ['Hello, ', ['name'], '!'],
        dataFormat: 'MESSAGE_TREE',
        hash: hashSource({
          source: ['Hello, ', ['name'], '!'],
          dataFormat: 'MESSAGE_TREE',
          context: 'welcome',
        }),
        context: 'welcome',
        filePaths: ['src/Page.ts'],
      },
    ]);
    expect(result.skippedFiles).toEqual(['src/Broken.tsx']);
    expect(result.errors).toEqual([expect.stringContaining('Broken.tsx')]);
    expect(result.warnings).toEqual([
      expect.stringContaining('Skipped a msg()'),
    ]);
  });

  it('isolates overlapping scans and rereads imported helpers after an edit', async () => {
    fs.writeFileSync(
      'src/Page.ts',
      `import { useGT } from 'gt-next';
      import { label } from './label';
      export function Page() { const t = useGT(); return label(t); }`
    );
    const write = (text: string) =>
      fs.writeFileSync(
        'src/label.ts',
        `export const label = (t: GT) => t\`${text}\`;`
      );
    const scan = () => extract({ library: 'gt-next', src: ['src/Page.ts'] });
    const validate = () =>
      getValidateJson(
        {
          files: { gtJson: { parsingFlags: {} } },
          parsingOptions: { conditionNames: [] },
        } as Parameters<typeof getValidateJson>[0],
        'gt-next',
        ['src/Page.ts']
      );
    write('Before');
    await validate();
    const [checks, first, second] = await Promise.all([
      validate(),
      scan(),
      scan(),
    ]);
    expect(checks).toEqual({});
    expect(first.entries.map((entry) => entry.source)).toEqual(['Before']);
    expect(second).toEqual(first);
    write('After');
    expect((await scan()).entries.map((entry) => entry.source)).toEqual([
      'After',
    ]);
  });
});
