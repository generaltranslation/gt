import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileToUpload } from 'generaltranslation/types';
import type { Settings, TranslateFlags } from '../../types/index.js';
import { runEnqueueWorkflow } from '../enqueue.js';

const api = vi.hoisted(() => ({
  queryFileData: vi.fn(),
  getOrphanedFiles: vi.fn(),
  enqueueFiles: vi.fn(),
}));
vi.mock('../../utils/api.js', () => ({ api }));
vi.mock('../../formats/files/collectFonts.js', () => ({
  collectFonts: () => [],
}));
vi.mock('../steps/BranchStep.js', () => ({
  BranchStep: class {
    async run() {
      return { currentBranch: { id: 'main' } };
    }
  },
}));
vi.mock('../../git/renames.js', () => ({
  readPreviousPaths: async () => new Map(),
}));
vi.mock('../../console/logging.js', () => ({
  logCollectedFiles: vi.fn(),
  logErrorAndExit: (message: string) => {
    throw new Error(message);
  },
}));

const file: FileToUpload = {
  fileId: 'new',
  versionId: 'v2',
  fileName: 'catalog-api.spec.yml',
  fileFormat: 'JSON',
  locale: 'en',
  content: '{}',
};
const old = {
  ...file,
  fileId: 'old',
  versionId: 'v1',
  fileName: 'catalog_api.spec.yml',
};
const settings = { locales: ['es'], defaultLocale: 'en' } as Settings;
const run = (files: FileToUpload[], force = false) =>
  runEnqueueWorkflow({ files, settings, options: { force } as TranslateFlags });

describe('standalone enqueue after upload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.getOrphanedFiles.mockResolvedValue({ orphanedFiles: [old, file] });
    api.queryFileData.mockResolvedValue({ translatedFiles: [] });
    api.enqueueFiles.mockResolvedValue({
      jobData: {},
      message: 'done',
      locales: ['es'],
    });
  });
  it('recomputes the former path when the new version was already uploaded', async () => {
    await run([file]);
    expect(api.getOrphanedFiles).toHaveBeenCalledWith('main', []);
    expect(api.enqueueFiles.mock.calls[0][0]).toMatchObject([
      { fileId: 'new', renamedFrom: { fileId: 'old', versionId: 'v1' } },
    ]);
  });

  it('uses a completed sibling while both names are still present', async () => {
    api.queryFileData.mockResolvedValue({
      translatedFiles: [
        { ...old, branchId: 'main', locale: 'es', completedAt: '2026-01-01' },
      ],
    });
    await run([file, old]);
    expect(api.enqueueFiles.mock.calls[0][0]).toMatchObject([
      { fileId: 'new', renamedFrom: { fileId: 'old', versionId: 'v1' } },
    ]);
  });
  it('preserves completed locales when another target language is new', async () => {
    api.queryFileData.mockResolvedValue({
      translatedFiles: [
        { ...old, branchId: 'main', locale: 'es', completedAt: '2026-01-01' },
      ],
    });
    await runEnqueueWorkflow({
      files: [file, old],
      settings: { ...settings, locales: ['es', 'ja'] },
      options: {} as TranslateFlags,
    });
    const sent = api.enqueueFiles.mock.calls[0][0];
    expect(sent[0].renamedFrom).toEqual({ fileId: 'old', versionId: 'v1' });
    expect(sent[1]).not.toHaveProperty('renamedFrom');
  });
  it('stops before enqueue when the translation status of coexisting names is unavailable', async () => {
    api.queryFileData.mockRejectedValue(new Error('unavailable'));
    await expect(run([file, old])).rejects.toThrow();
    expect(api.enqueueFiles).not.toHaveBeenCalled();
  });
  it('does not infer a direction when neither sibling is translated', async () => {
    await run([file, old]);
    for (const sent of api.enqueueFiles.mock.calls[0][0])
      expect(sent).not.toHaveProperty('renamedFrom');
  });
  it('does not look up renames when forced', async () => {
    await run([file], true);
    expect(api.getOrphanedFiles).not.toHaveBeenCalled();
    expect(api.enqueueFiles.mock.calls[0][0][0]).not.toHaveProperty(
      'renamedFrom'
    );
  });
});
