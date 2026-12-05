import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { fingerprintRef } from '../refs.ts';

const root = mkdtempSync(join(tmpdir(), 'gt-runtime-bench-refs-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

it('changes when the built CLI changes without a source change', () => {
  for (const name of [
    'gt-next',
    'gt-i18n',
    '@generaltranslation/compiler',
    'gt',
  ]) {
    const directory = join(root, 'packages', name.replace(/\W/g, '-'));
    mkdirSync(join(directory, 'dist'), { recursive: true });
    writeFileSync(join(directory, 'package.json'), JSON.stringify({ name }));
  }
  writeFileSync(join(root, 'pnpm-lock.yaml'), '');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root });
  git('init', '-q');
  git('add', '.');
  git(
    '-c',
    'user.name=bench',
    '-c',
    'user.email=bench@example.com',
    'commit',
    '-qm',
    'packages'
  );
  const cli = join(root, 'packages', 'gt', 'dist', 'main.js');
  writeFileSync(cli, 'build A');
  const first = fingerprintRef(root);
  writeFileSync(cli, 'build B');
  expect(fingerprintRef(root)).not.toBe(first);
});
