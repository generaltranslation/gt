import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UploadSourcesStep } from '../UploadSourcesStep.js';
import type { FileToUpload } from 'generaltranslation/types';
import type { BranchData } from '../../../types/branch.js';
import {
  clearOrphanedFileNames,
  getOrphanedFileNames,
} from '../../../state/orphanedFileNames.js';

vi.mock('../../../git/renames.js', () => ({
  readPreviousPaths: async () => new Map(),
}));

// Mock the GT class
const mockGt = {
  queryFileData: vi.fn(),
  getOrphanedFiles: vi.fn(),
  processFileMoves: vi.fn(),
  uploadSourceFiles: vi.fn(),
};

// Mock the logger
vi.mock('../../console/logger.js', () => ({
  logger: {
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    createSpinner: () => ({
      start: vi.fn(),
      stop: vi.fn(),
      message: vi.fn(),
    }),
  },
}));

describe('UploadSourcesStep', () => {
  const mockSettings = {
    defaultLocale: 'en',
    modelProvider: undefined,
  };

  const mockBranchData: BranchData = {
    currentBranch: { id: 'branch-123', name: 'main' },
    incomingBranch: null,
    checkedOutBranch: null,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('move detection', () => {
    it.each([
      ['catalog_api.spec.yml', 'catalog-api.spec.yml', false],
      ['items-api_api.spec.yml', 'items-api.spec.yml', true],
    ])(
      'keeps the edited version when %s becomes %s',
      async (oldName, newName, uploaded) => {
        const local: FileToUpload = {
          fileId: 'new',
          versionId: 'edited',
          fileName: 'specs/' + newName,
          fileFormat: 'JSON',
          content: '{}',
          locale: 'en',
        };
        const previous = { fileId: 'old', versionId: 'original' };
        const reference = {
          ...local,
          branchId: mockBranchData.currentBranch.id,
        };
        mockGt.queryFileData.mockResolvedValue({
          sourceFiles: uploaded ? [reference] : [],
        });
        mockGt.getOrphanedFiles.mockResolvedValue({
          orphanedFiles: [{ ...previous, fileName: 'specs/' + oldName }],
        });
        mockGt.uploadSourceFiles.mockResolvedValue({
          uploadedFiles: uploaded ? [] : [reference],
        });

        const result = await new UploadSourcesStep(mockGt, mockSettings).run({
          files: [local],
          branchData: mockBranchData,
        });

        expect(mockGt.processFileMoves).not.toHaveBeenCalled();
        expect(mockGt.uploadSourceFiles.mock.calls[0][0]).toHaveLength(
          uploaded ? 0 : 1
        );
        expect(result).toMatchObject([
          { fileId: 'new', versionId: 'edited', renamedFrom: previous },
        ]);
      }
    );

    it.each([
      {
        reason: 'two former paths',
        sources: ['a_b.json', 'A_b.json'],
        destinations: ['a-b.json'],
      },
      {
        reason: 'two new paths',
        sources: ['a_b.json'],
        destinations: ['A-B.json', 'a-b.json'],
      },
      {
        reason: 'different directories',
        sources: ['old/a_b.json'],
        destinations: ['new/a-b.json'],
      },
      {
        reason: 'different names',
        sources: ['other.json'],
        destinations: ['a-b.json'],
      },
      {
        reason: 'a different branch',
        sources: ['a_b.json'],
        destinations: ['a-b.json'],
        branchId: 'other',
      },
    ])(
      'ignores an edited rename with $reason',
      async ({ sources, destinations, branchId }) => {
        const files = destinations.map(
          (fileName): FileToUpload => ({
            fileName,
            fileId: fileName,
            versionId: 'edited',
            fileFormat: 'JSON',
            content: '{}',
            locale: 'en',
            branchId: branchId ?? mockBranchData.currentBranch.id,
          })
        );
        mockGt.queryFileData.mockResolvedValue({ sourceFiles: files });
        mockGt.getOrphanedFiles.mockResolvedValue({
          orphanedFiles: sources.map((fileName) => ({
            fileId: fileName,
            versionId: 'old',
            fileName,
          })),
        });
        mockGt.uploadSourceFiles.mockResolvedValue({ uploadedFiles: [] });

        const result = await new UploadSourcesStep(mockGt, mockSettings).run({
          files,
          branchData: mockBranchData,
        });
        expect(result.map((file) => file.renamedFrom)).toEqual(
          files.map(() => undefined)
        );
        expect(mockGt.processFileMoves).not.toHaveBeenCalled();
      }
    );

    it('should detect a file move when versionId matches but fileId differs', async () => {
      const localFiles: FileToUpload[] = [
        {
          content: 'test content',
          fileName: 'locales/en.json', // New path
          fileFormat: 'JSON',
          locale: 'en',
          fileId: 'new-file-id-hash', // New hash (from new path)
          versionId: 'same-content-hash', // Same content
        },
      ];

      // Server has the file at old path
      mockGt.queryFileData.mockResolvedValue({
        sourceFiles: [],
      });
      mockGt.getOrphanedFiles.mockResolvedValue({
        orphanedFiles: [
          {
            fileId: 'old-file-id-hash', // Old hash (from old path)
            versionId: 'same-content-hash', // Same content
            fileName: 'src/i18n/en.json', // Old path
          },
        ],
      });

      mockGt.processFileMoves.mockResolvedValue({
        results: [
          {
            oldFileId: 'old-file-id-hash',
            newFileId: 'new-file-id-hash',
            success: true,
            newSourceFileId: 'new-source-id',
            clonedTranslationsCount: 2,
          },
        ],
        summary: { total: 1, succeeded: 1, failed: 0 },
      });

      mockGt.uploadSourceFiles.mockResolvedValue({
        uploadedFiles: [],
        count: 0,
      });

      const step = new UploadSourcesStep(mockGt, mockSettings);
      await step.run({ files: localFiles, branchData: mockBranchData });

      // Verify move was detected and processed
      expect(mockGt.processFileMoves).toHaveBeenCalledWith(
        [
          {
            oldFileId: 'old-file-id-hash',
            newFileId: 'new-file-id-hash',
            newFileName: 'locales/en.json',
          },
        ],
        { branchId: 'branch-123' }
      );
    });

    it('should not detect move when versionId differs', async () => {
      const localFiles: FileToUpload[] = [
        {
          content: 'new content',
          fileName: 'locales/en.json',
          fileFormat: 'JSON',
          locale: 'en',
          fileId: 'new-file-id-hash',
          versionId: 'new-content-hash', // Different content
        },
      ];

      mockGt.queryFileData.mockResolvedValue({
        sourceFiles: [],
      });
      mockGt.getOrphanedFiles.mockResolvedValue({
        orphanedFiles: [
          {
            fileId: 'old-file-id-hash',
            versionId: 'old-content-hash', // Different content
            fileName: 'src/i18n/en.json',
          },
        ],
      });

      mockGt.uploadSourceFiles.mockResolvedValue({
        uploadedFiles: [{ fileId: 'new-file-id-hash' }],
        count: 1,
      });

      const step = new UploadSourcesStep(mockGt, mockSettings);
      await step.run({ files: localFiles, branchData: mockBranchData });

      // No move should be processed - it's a new file
      expect(mockGt.processFileMoves).not.toHaveBeenCalled();
    });

    it('should not detect move when fileId is the same', async () => {
      const localFiles: FileToUpload[] = [
        {
          content: 'test content',
          fileName: 'locales/en.json',
          fileFormat: 'JSON',
          locale: 'en',
          fileId: 'same-file-id-hash',
          versionId: 'same-content-hash',
        },
      ];

      mockGt.queryFileData.mockResolvedValue({
        sourceFiles: [
          {
            branchId: 'branch-123',
            fileId: 'same-file-id-hash',
            versionId: 'same-content-hash',
          },
        ],
      });
      mockGt.getOrphanedFiles.mockResolvedValue({
        orphanedFiles: [],
      });

      mockGt.uploadSourceFiles.mockResolvedValue({
        uploadedFiles: [],
        count: 0,
      });

      const step = new UploadSourcesStep(mockGt, mockSettings);
      await step.run({ files: localFiles, branchData: mockBranchData });

      // No move, file already exists at same path
      expect(mockGt.processFileMoves).not.toHaveBeenCalled();
    });

    it('should detect multiple moves in a batch', async () => {
      const localFiles: FileToUpload[] = [
        {
          content: 'content 1',
          fileName: 'locales/en.json',
          fileFormat: 'JSON',
          locale: 'en',
          fileId: 'new-id-1',
          versionId: 'version-1',
        },
        {
          content: 'content 2',
          fileName: 'locales/es.json',
          fileFormat: 'JSON',
          locale: 'es',
          fileId: 'new-id-2',
          versionId: 'version-2',
        },
      ];

      mockGt.queryFileData.mockResolvedValue({
        sourceFiles: [],
      });
      mockGt.getOrphanedFiles.mockResolvedValue({
        orphanedFiles: [
          {
            fileId: 'old-id-1',
            versionId: 'version-1',
            fileName: 'old/en.json',
          },
          {
            fileId: 'old-id-2',
            versionId: 'version-2',
            fileName: 'old/es.json',
          },
        ],
      });

      mockGt.processFileMoves.mockResolvedValue({
        results: [
          { oldFileId: 'old-id-1', newFileId: 'new-id-1', success: true },
          { oldFileId: 'old-id-2', newFileId: 'new-id-2', success: true },
        ],
        summary: { total: 2, succeeded: 2, failed: 0 },
      });

      mockGt.uploadSourceFiles.mockResolvedValue({
        uploadedFiles: [],
        count: 0,
      });

      const step = new UploadSourcesStep(mockGt, mockSettings);
      await step.run({ files: localFiles, branchData: mockBranchData });

      expect(mockGt.processFileMoves).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            oldFileId: 'old-id-1',
            newFileId: 'new-id-1',
          }),
          expect.objectContaining({
            oldFileId: 'old-id-2',
            newFileId: 'new-id-2',
          }),
        ]),
        { branchId: 'branch-123' }
      );
    });

    it('should skip upload for successfully moved files', async () => {
      const localFiles: FileToUpload[] = [
        {
          content: 'content',
          fileName: 'locales/en.json',
          fileFormat: 'JSON',
          locale: 'en',
          fileId: 'new-file-id',
          versionId: 'content-hash',
        },
      ];

      mockGt.queryFileData.mockResolvedValue({
        sourceFiles: [],
      });
      mockGt.getOrphanedFiles.mockResolvedValue({
        orphanedFiles: [
          {
            fileId: 'old-file-id',
            versionId: 'content-hash',
            fileName: 'old.json',
          },
        ],
      });

      mockGt.processFileMoves.mockResolvedValue({
        results: [
          { oldFileId: 'old-file-id', newFileId: 'new-file-id', success: true },
        ],
        summary: { total: 1, succeeded: 1, failed: 0 },
      });

      mockGt.uploadSourceFiles.mockResolvedValue({
        uploadedFiles: [],
        count: 0,
      });

      const step = new UploadSourcesStep(mockGt, mockSettings);
      const result = await step.run({
        files: localFiles,
        branchData: mockBranchData,
      });

      // Upload should be called with empty array (file was moved, not uploaded)
      expect(mockGt.uploadSourceFiles).toHaveBeenCalledWith(
        [], // No files to upload
        expect.any(Object)
      );

      // Result should include the moved file
      expect(result).toContainEqual(
        expect.objectContaining({ fileId: 'new-file-id' })
      );
    });

    it('should handle empty files array', async () => {
      const step = new UploadSourcesStep(mockGt, mockSettings);
      const result = await step.run({
        files: [],
        branchData: mockBranchData,
      });

      expect(result).toEqual([]);
      expect(mockGt.queryFileData).not.toHaveBeenCalled();
      expect(mockGt.processFileMoves).not.toHaveBeenCalled();
    });

    it('should handle no orphaned files', async () => {
      const localFiles: FileToUpload[] = [
        {
          content: 'new content',
          fileName: 'brand-new.json',
          fileFormat: 'JSON',
          locale: 'en',
          fileId: 'brand-new-id',
          versionId: 'brand-new-version',
        },
      ];

      mockGt.queryFileData.mockResolvedValue({
        sourceFiles: [],
      });
      mockGt.getOrphanedFiles.mockResolvedValue({
        orphanedFiles: [], // No orphaned files
      });

      mockGt.uploadSourceFiles.mockResolvedValue({
        uploadedFiles: [{ fileId: 'brand-new-id' }],
        count: 1,
      });

      const step = new UploadSourcesStep(mockGt, mockSettings);
      await step.run({ files: localFiles, branchData: mockBranchData });

      expect(mockGt.processFileMoves).not.toHaveBeenCalled();
      expect(mockGt.uploadSourceFiles).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            source: expect.objectContaining({ fileId: 'brand-new-id' }),
          }),
        ]),
        expect.any(Object)
      );
    });
  });
  describe('orphaned file names', () => {
    beforeEach(() => clearOrphanedFileNames());

    it('records every orphan, including the old names of moved files', async () => {
      const file = (fileName: string, versionId: string): FileToUpload => ({
        content: versionId,
        fileName,
        fileFormat: 'MDX',
        locale: 'en',
        fileId: `id:${fileName}`,
        versionId,
      });
      mockGt.queryFileData.mockResolvedValue({ sourceFiles: [] });
      mockGt.getOrphanedFiles.mockResolvedValue({
        orphanedFiles: [
          {
            fileId: 'id:docs/old.mdx',
            versionId: 'v1',
            fileName: 'docs/old.mdx',
          },
          {
            fileId: 'id:docs/removed.mdx',
            versionId: 'v2',
            fileName: 'docs/removed.mdx',
          },
        ],
      });
      mockGt.processFileMoves.mockResolvedValue({
        results: [
          {
            oldFileId: 'id:docs/old.mdx',
            newFileId: 'id:docs/new.mdx',
            success: true,
          },
        ],
        summary: { total: 1, succeeded: 1, failed: 0 },
      });
      mockGt.uploadSourceFiles.mockResolvedValue({ uploadedFiles: [] });

      const step = new UploadSourcesStep(
        mockGt as never,
        mockSettings as never
      );
      await step.run({
        files: [file('docs/new.mdx', 'v1')],
        branchData: mockBranchData,
      });

      expect(getOrphanedFileNames()).toEqual([
        'docs/old.mdx',
        'docs/removed.mdx',
      ]);
    });

    it('clears names from an earlier run when there are no files', async () => {
      const step = new UploadSourcesStep(
        mockGt as never,
        mockSettings as never
      );
      mockGt.queryFileData.mockResolvedValue({ sourceFiles: [] });
      mockGt.getOrphanedFiles.mockResolvedValue({
        orphanedFiles: [
          { fileId: 'id:a', versionId: 'v', fileName: 'docs/a.mdx' },
        ],
      });
      mockGt.uploadSourceFiles.mockResolvedValue({ uploadedFiles: [] });
      await step.run({
        files: [
          {
            content: 'b',
            fileName: 'docs/b.mdx',
            fileFormat: 'MDX',
            locale: 'en',
            fileId: 'id:b',
            versionId: 'b',
          },
        ],
        branchData: mockBranchData,
      });

      await step.run({ files: [], branchData: mockBranchData });

      expect(getOrphanedFileNames()).toBeNull();
    });
  });
});
