import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  parseRemoteTagTargets,
  run,
  validateReleaseVersions,
} from '../check-release-versions.mjs';

const temporaryRoots = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    temporaryRoots
      .splice(0)
      .map((root) => rm(root, { recursive: true, force: true }))
  );
});

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

async function writeFiles(root, files) {
  await Promise.all(
    Object.entries(files).map(async ([relativePath, contents]) => {
      const absolutePath = path.join(root, relativePath);
      await mkdir(path.dirname(absolutePath), { recursive: true });
      await writeFile(absolutePath, contents);
    })
  );
}

async function createTempDir(prefix) {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  temporaryRoots.push(dir);
  return dir;
}

async function createReleaseRepo(baseFiles, headFiles) {
  const repo = await createTempDir('check-release-versions-');
  git(['init', '-q'], repo);
  git(['config', 'user.name', 'Test User'], repo);
  git(['config', 'user.email', 'test@example.com'], repo);

  await writeFiles(repo, baseFiles);
  git(['add', '.'], repo);
  git(['commit', '-q', '-m', 'base'], repo);

  await writeFiles(repo, headFiles);
  git(['add', '.'], repo);
  git(['commit', '-q', '-m', '[ci] release'], repo);

  return repo;
}

function createMockFetch(packagesByName) {
  return async (url) => {
    const encodedName = url.slice('https://registry.npmjs.org/'.length);
    const name = decodeURIComponent(encodedName);
    const metadata = packagesByName[name];
    if (!metadata) {
      return { status: 404, ok: false };
    }
    return {
      status: 200,
      ok: true,
      json: async () => metadata,
    };
  };
}

describe('parseRemoteTagTargets', () => {
  test('prefers peeled annotated tag SHAs over tag object SHAs', () => {
    const output = [
      'aaaa1111\trefs/tags/@generaltranslation/api@0.6.1',
      'bbbb2222\trefs/tags/@generaltranslation/api@0.6.1^{}',
      'cccc3333\trefs/tags/gt@2.28.7',
    ].join('\n');

    expect(parseRemoteTagTargets(output)).toEqual(
      new Map([
        ['@generaltranslation/api@0.6.1', 'bbbb2222'],
        ['gt@2.28.7', 'cccc3333'],
      ])
    );
  });
});

describe('validateReleaseVersions', () => {
  test('passes when all changed versions are unpublished and advance latest', async () => {
    const repo = await createReleaseRepo(
      {
        'packages/javascript/a/package.json': JSON.stringify({
          name: '@generaltranslation/a',
          version: '1.0.0',
        }),
      },
      {
        'packages/javascript/a/package.json': JSON.stringify({
          name: '@generaltranslation/a',
          version: '1.0.1',
        }),
      }
    );

    const result = await validateReleaseVersions({
      cwd: repo,
      fetchImpl: createMockFetch({
        '@generaltranslation/a': {
          'dist-tags': { latest: '1.0.0' },
          versions: { '1.0.0': {} },
        },
      }),
    });

    expect(result).toEqual({
      changedCount: 1,
      alreadyTaggedCount: 0,
      errors: [],
    });
  });

  test('ignores other language packages and nested JavaScript fixtures', async () => {
    const fixture = JSON.stringify({ name: 'fixture', version: '0.0.0' });
    const repo = await createReleaseRepo(
      { 'README.md': 'test' },
      {
        'packages/blood/package.json': fixture,
        'packages/javascript/a/fixture/package.json': fixture,
      }
    );
    const fetchImpl = vi.fn();
    const result = await validateReleaseVersions({ cwd: repo, fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.changedCount).toBe(0);
    expect(result.errors).toEqual([]);
  });

  test('fails when an already published version is not tagged at HEAD', async () => {
    const repo = await createReleaseRepo(
      {
        'packages/javascript/a/package.json': JSON.stringify({
          name: '@generaltranslation/a',
          version: '1.0.0',
        }),
      },
      {
        'packages/javascript/a/package.json': JSON.stringify({
          name: '@generaltranslation/a',
          version: '1.0.1',
        }),
      }
    );

    // Tagging an earlier commit must not exempt a collision on HEAD.
    git(['tag', '@generaltranslation/a@1.0.1', 'HEAD^'], repo);

    const result = await validateReleaseVersions({
      cwd: repo,
      fetchImpl: createMockFetch({
        '@generaltranslation/a': {
          'dist-tags': { latest: '1.0.1' },
          versions: { '1.0.0': {}, '1.0.1': {} },
        },
      }),
    });

    expect(result.errors).toEqual([
      '@generaltranslation/a@1.0.1 is already published',
    ]);
  });

  test('fails when an already published version tagged at HEAD is superseded by npm latest', async () => {
    const repo = await createReleaseRepo(
      {
        'packages/javascript/a/package.json': JSON.stringify({
          name: '@generaltranslation/a',
          version: '1.0.0',
        }),
      },
      {
        'packages/javascript/a/package.json': JSON.stringify({
          name: '@generaltranslation/a',
          version: '1.0.1',
        }),
      }
    );

    git(['tag', '-a', '@generaltranslation/a@1.0.1', '-m', 'release'], repo);

    const result = await validateReleaseVersions({
      cwd: repo,
      fetchImpl: createMockFetch({
        '@generaltranslation/a': {
          'dist-tags': { latest: '1.0.2' },
          versions: { '1.0.0': {}, '1.0.1': {}, '1.0.2': {} },
        },
      }),
    });

    expect(result.errors).toEqual([
      '@generaltranslation/a@1.0.1 is superseded by npm latest 1.0.2',
    ]);
  });

  test('allows already published packages tagged at HEAD while validating remaining packages', async () => {
    const repo = await createReleaseRepo(
      {
        'packages/javascript/a/package.json': JSON.stringify({
          name: '@generaltranslation/a',
          version: '1.0.0',
        }),
        'packages/javascript/b/package.json': JSON.stringify({
          name: 'gt-b',
          version: '2.0.0',
        }),
      },
      {
        'packages/javascript/a/package.json': JSON.stringify({
          name: '@generaltranslation/a',
          version: '1.0.1',
        }),
        'packages/javascript/b/package.json': JSON.stringify({
          name: 'gt-b',
          version: '2.0.1',
        }),
      }
    );

    git(['tag', '-a', '@generaltranslation/a@1.0.1', '-m', 'release'], repo);

    const result = await validateReleaseVersions({
      cwd: repo,
      fetchImpl: createMockFetch({
        '@generaltranslation/a': {
          'dist-tags': { latest: '1.0.1' },
          versions: { '1.0.0': {}, '1.0.1': {} },
        },
        'gt-b': {
          'dist-tags': { latest: '2.0.0' },
          versions: { '2.0.0': {} },
        },
      }),
    });

    expect(result).toEqual({
      changedCount: 2,
      alreadyTaggedCount: 1,
      errors: [],
    });
  });

  test('resolves annotated tags from origin when local checkout has no tags', async () => {
    const remoteRepo = await createTempDir('check-release-versions-remote-');
    git(['init', '--bare', '-q'], remoteRepo);

    const sourceRepo = await createReleaseRepo(
      {
        'packages/javascript/a/package.json': JSON.stringify({
          name: '@generaltranslation/a',
          version: '1.0.0',
        }),
        'packages/javascript/b/package.json': JSON.stringify({
          name: 'gt-b',
          version: '2.0.0',
        }),
      },
      {
        'packages/javascript/a/package.json': JSON.stringify({
          name: '@generaltranslation/a',
          version: '1.0.1',
        }),
        'packages/javascript/b/package.json': JSON.stringify({
          name: 'gt-b',
          version: '2.0.1',
        }),
      }
    );

    git(['remote', 'add', 'origin', remoteRepo], sourceRepo);
    git(['push', '-q', 'origin', 'HEAD:refs/heads/main'], sourceRepo);
    git(
      ['tag', '-a', '@generaltranslation/a@1.0.1', '-m', 'release'],
      sourceRepo
    );
    git(['push', '-q', 'origin', '@generaltranslation/a@1.0.1'], sourceRepo);

    const ciCheckout = await createTempDir('check-release-versions-ci-');
    git(['init', '-q'], ciCheckout);
    git(['remote', 'add', 'origin', remoteRepo], ciCheckout);
    git(
      ['fetch', '-q', '--no-tags', '--depth=2', 'origin', 'main'],
      ciCheckout
    );
    git(['checkout', '-q', 'FETCH_HEAD'], ciCheckout);

    expect(git(['tag'], ciCheckout)).toBe('');

    const stdout = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);

    const exitCode = await run({
      cwd: ciCheckout,
      fetchImpl: createMockFetch({
        '@generaltranslation/a': {
          'dist-tags': { latest: '1.0.1' },
          versions: { '1.0.0': {}, '1.0.1': {} },
        },
        'gt-b': {
          'dist-tags': { latest: '2.0.0' },
          versions: { '2.0.0': {} },
        },
      }),
    });

    expect(exitCode).toBe(0);
    expect(stdout).toHaveBeenCalledWith(
      'Validated 2 changed package versions (1 already published from this commit).\n'
    );
  });
});
