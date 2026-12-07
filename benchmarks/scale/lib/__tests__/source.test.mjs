import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, expect, it } from 'vitest';
import { resolveRefs } from '../runner/source.mjs';

let repo;
let git;
const commits = {};

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), 'scale-refs-'));
  git = (...args) =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  const commit = (name) => {
    git(
      '-c',
      'user.name=bench',
      '-c',
      'user.email=bench@example.invalid',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      name
    );
    commits[name] = git('rev-parse', 'HEAD');
  };
  writeFileSync(join(repo, 'page.txt'), 'fork');
  git('add', 'page.txt');
  commit('fork');
  git('checkout', '-q', '-b', 'feature');
  commit('feature');
  git('checkout', '-q', 'main');
  commit('later');
});

it.each([
  [false, 'fork'],
  [true, 'later'],
])(
  'compares the head with base (exactBase %s) at %s',
  async (exactBase, base) => {
    const refs = await resolveRefs(repo, {
      base: 'main',
      head: 'feature',
      exactBase,
    });
    expect([refs.base.sha, refs.head.sha]).toEqual([
      commits[base],
      commits.feature,
    ]);
  }
);

it.each([
  ['an edited tracked file', 'page.txt'],
  ['a new untracked file', 'new.txt'],
])('keeps a current checkout behind the base with %s', async (_, file) => {
  const checkout = join(mkdtempSync(join(tmpdir(), 'scale-refs-')), 'checkout');
  git('worktree', 'add', '-q', '--detach', checkout, commits.fork);
  writeFileSync(join(checkout, file), 'edited');
  const refs = await resolveRefs(checkout, {
    base: 'main',
    head: '.',
    exactBase: false,
  });
  expect([refs.base.sha, refs.head.sha, refs.head.dirty]).toEqual([
    commits.fork,
    commits.fork,
    true,
  ]);
});
