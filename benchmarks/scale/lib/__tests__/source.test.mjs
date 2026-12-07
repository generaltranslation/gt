import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, expect, it } from 'vitest';
import { resolveRefs } from '../runner/source.mjs';

let repo;
const commits = {};

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), 'scale-refs-'));
  const git = (...args) =>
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
