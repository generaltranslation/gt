import { describe, expect, it, vi } from 'vitest';
import type { FileToUpload } from 'generaltranslation/types';
import { previousPaths, readPreviousPaths } from '../../../git/renames.js';
import { attachRenames, planFileMoves } from '../fileRenames.js';

vi.mock('../../../git/renames.js', { spy: true });

const branchId = 'main';
function local(fileName: string, versionId = 'v1') {
  return {
    fileId: fileName,
    versionId,
    fileName,
    fileFormat: 'JSON',
    content: '{}',
    locale: 'en',
    branchId,
  } satisfies FileToUpload;
}

describe('exact moves', () => {
  const old = local('old.json');
  const next = local('next.json');
  it.each([
    ['two sources', [next], [old, local('another.json')]],
    ['two destinations', [next, local('another.json')], [old]],
    ['an existing destination', [next], [old, local('next.json', 'v0')]],
    ['a different branch', [{ ...next, branchId: 'other' }], [old]],
  ] as const)('avoids moving a head for %s', (_, files, heads) => {
    expect(planFileMoves([...files], [...heads], branchId).moves).toEqual([]);
  });

  it('keeps current files out of the orphan list', () => {
    const active = local('active.json', 'v2');
    expect(planFileMoves([next, active], [old, active], branchId)).toEqual({
      moves: [
        {
          oldFileId: old.fileId,
          newFileId: next.fileId,
          newFileName: next.fileName,
        },
      ],
      orphans: [old],
    });
  });
});

describe('edited renames', () => {
  it('uses a non-destructive hint for an exact match with existing destination history', async () => {
    const file = local('new.json');
    const old = local('original.json');
    const { moves, orphans } = planFileMoves(
      [file],
      [old, local('new.json', 'v0')],
      branchId
    );
    expect(moves).toEqual([]);
    vi.mocked(readPreviousPaths).mockResolvedValueOnce(new Map());
    await attachRenames([file], orphans, branchId, moves);
    expect(file).toHaveProperty('renamedFrom', {
      fileId: old.fileId,
      versionId: old.versionId,
    });
  });

  it('requires matching directory names on Windows', async () => {
    const file = local('plan-A\\en.json');
    vi.mocked(readPreviousPaths).mockResolvedValueOnce(new Map());
    await attachRenames([file], [local('plan_A\\en.json', 'v0')], branchId);
    expect(file).not.toHaveProperty('renamedFrom');
  });

  it('uses the closest Git predecessor across directories, even with conflicting normalized names', async () => {
    const file = local('new dir/a-b.json');
    const prior = local('old dir/middle.json', 'v0');
    vi.mocked(readPreviousPaths).mockResolvedValueOnce(
      previousPaths(
        [
          'M',
          'docs',
          'R085',
          prior.fileName,
          file.fileName,
          'R100',
          'old.json',
          prior.fileName,
          '',
        ].join('\0')
      )
    );
    await attachRenames(
      [file],
      [prior, local('old.json'), local('new dir/a_b.json')],
      branchId
    );
    expect(file).toHaveProperty('renamedFrom', {
      fileId: prior.fileId,
      versionId: prior.versionId,
    });
  });

  it('follows intermediate names that were never uploaded', async () => {
    const file = local('moved.json');
    const old = local('old\npath.json', 'v0');
    vi.mocked(readPreviousPaths).mockResolvedValueOnce(
      previousPaths(
        [
          'R085',
          'middle.json',
          file.fileName,
          'R100',
          old.fileName,
          'middle.json',
          '',
        ].join('\0')
      )
    );
    await attachRenames([file], [old], branchId);
    expect(file).toHaveProperty('renamedFrom', {
      fileId: old.fileId,
      versionId: old.versionId,
    });
  });

  it('stops at a newly created file even if a previous file at that path was renamed', async () => {
    const file = local('new.json');
    vi.mocked(readPreviousPaths).mockResolvedValueOnce(
      previousPaths(
        [
          'A',
          file.fileName,
          'D',
          file.fileName,
          'R090',
          'old.json',
          file.fileName,
          '',
        ].join('\0')
      )
    );
    await attachRenames([file], [local('old.json', 'v0')], branchId);
    expect(file).not.toHaveProperty('renamedFrom');
  });
});
