import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { matchFiles } from '../matchFiles';

// Real files on disk: the behaviour under test is how fast-glob reads the
// patterns, so a mocked match would assert the fix against itself.
let root: string;

const write = (relativePath: string) => {
  const target = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, 'export default 1;\n');
};

const relative = (files: string[]) =>
  files.map((file) => path.relative(root, file)).sort();

describe('matchFiles', () => {
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-match-files-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('matches a route-group folder named literally in the pattern', () => {
    write('src/app/(marketing)/page.tsx');

    expect(
      relative(matchFiles(root, ['src/app/(marketing)/page.tsx']))
    ).toEqual(['src/app/(marketing)/page.tsx']);
  });

  it('matches a route-group folder combined with a wildcard', () => {
    write('src/app/(marketing)/page.tsx');
    write('src/app/(marketing)/layout.tsx');

    expect(relative(matchFiles(root, ['src/app/(marketing)/*.tsx']))).toEqual([
      'src/app/(marketing)/layout.tsx',
      'src/app/(marketing)/page.tsx',
    ]);
  });

  it('keeps glob wildcards working in a normal pattern', () => {
    write('src/app/(marketing)/page.tsx');
    write('src/app/shop/page.tsx');

    expect(relative(matchFiles(root, ['src/app/**/page.tsx']))).toEqual([
      'src/app/(marketing)/page.tsx',
      'src/app/shop/page.tsx',
    ]);
  });

  it('still matches a dynamic segment written as a character class', () => {
    write('src/app/[slug]/page.tsx');

    expect(relative(matchFiles(root, ['src/app/[slug]/page.tsx']))).toEqual([
      'src/app/[slug]/page.tsx',
    ]);
  });

  it('returns no match for a route group that is not on disk', () => {
    write('src/app/shop/page.tsx');

    expect(matchFiles(root, ['src/app/(marketing)/page.tsx'])).toEqual([]);
  });

  it('keeps pattern order and drops duplicates across patterns', () => {
    write('src/z/z.tsx');
    write('src/a/a.tsx');

    expect(matchFiles(root, ['src/z/*.tsx', 'src/a/*.tsx'])).toEqual([
      path.join(root, 'src/z/z.tsx'),
      path.join(root, 'src/a/a.tsx'),
    ]);
    expect(relative(matchFiles(root, ['src/a/*.tsx', 'src/**/a.tsx']))).toEqual(
      ['src/a/a.tsx']
    );
  });

  it.each([
    ['a route-group match', '!**/skip/**'],
    [
      'an exclusion naming the same route group',
      '!src/app/(marketing)/skip/**',
    ],
  ])('applies %s', (_case, exclusion) => {
    write('src/app/(marketing)/page.tsx');
    write('src/app/(marketing)/skip/page.tsx');

    expect(
      relative(matchFiles(root, ['src/app/(marketing)/**/*.tsx', exclusion]))
    ).toEqual(['src/app/(marketing)/page.tsx']);
  });

  it('applies a negative pattern to a normal match', () => {
    write('app/main.py');
    write('tests/test_view.py');
    write('venv/lib/helper.py');

    expect(relative(matchFiles(root, ['**/*.py', '!**/tests/**']))).toEqual([
      'app/main.py',
      'venv/lib/helper.py',
    ]);
  });

  it('treats a leading extglob as a pattern, not as an exclusion', () => {
    write('page.tsx');
    write('page.test.tsx');

    expect(relative(matchFiles(root, ['!(*.test).tsx']))).toEqual(['page.tsx']);
  });

  it('keeps an already escaped exclusion from excluding nothing', () => {
    write('src/app/(marketing)/page.tsx');

    expect(
      relative(
        matchFiles(root, [
          'src/app/(marketing)/*.tsx',
          '!src/app/\\(marketing\\)/draft.tsx',
        ])
      )
    ).toEqual(['src/app/(marketing)/page.tsx']);
  });

  it('excludes the whole route group from a wider pattern', () => {
    write('src/app/home.tsx');
    write('src/app/(marketing)/page.tsx');

    expect(
      relative(
        matchFiles(root, ['src/app/**/*.tsx', '!src/app/(marketing)/**'])
      )
    ).toEqual(['src/app/home.tsx']);
  });

  it('stays empty when the pattern is excluded in full', () => {
    write('src/app/(marketing)/page.tsx');

    expect(
      matchFiles(root, ['src/app/(marketing)/*.tsx', '!src/app/(marketing)/**'])
    ).toEqual([]);
  });
});
