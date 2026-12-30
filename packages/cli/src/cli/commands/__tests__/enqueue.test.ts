import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileToUpload } from 'generaltranslation';
import type { Settings, TranslateFlags } from '../../../types/index.js';
import type { InlineLibrary } from '../../../types/libraries.js';
import { handleEnqueue } from '../enqueue.js';
import { collectFiles } from '../../../formats/files/collectFiles.js';
import { runEnqueueWorkflow } from '../../../workflows/enqueue.js';
import { logCollectedFiles } from '../../../console/logging.js';
import { warnManualReviewSetup } from '../../../translation/reviewSetupWarning.js';

vi.mock('../../../formats/files/collectFiles.js', () => ({
  collectFiles: vi.fn(),
}));

vi.mock('../../../workflows/enqueue.js', () => ({
  runEnqueueWorkflow: vi.fn(),
}));

vi.mock('../../../console/logging.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../console/logging.js')>()),
  logCollectedFiles: vi.fn(),
}));

vi.mock('../utils/validation.js', () => ({
  hasValidCredentials: vi.fn(() => true),
  hasValidLocales: vi.fn(() => true),
}));

vi.mock('../../../translation/reviewSetupWarning.js', () => ({
  warnManualReviewSetup: vi.fn(),
}));

const options = { dryRun: false } as TranslateFlags;
const settings = {
  files: {},
  locales: ['es'],
  defaultLocale: 'en',
} as Settings;

describe.each<InlineLibrary>(['gt-vue', 'gt-react'])(
  'handleEnqueue %s catalog label',
  (inlineLibrary) => {
    beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(collectFiles).mockResolvedValue({
        files: [],
        reactComponents: 0,
        inlineLibrary,
        publishMap: new Map(),
        saveExtractionCache: () => {},
      });
      vi.mocked(runEnqueueWorkflow).mockResolvedValue([]);
    });

    it('saves the extraction cache only once the enqueue succeeds', async () => {
      const saveExtractionCache = vi.fn();
      vi.mocked(collectFiles).mockResolvedValue({
        files: [],
        reactComponents: 0,
        inlineLibrary,
        publishMap: new Map(),
        saveExtractionCache,
      });
      vi.mocked(runEnqueueWorkflow).mockRejectedValueOnce(new Error('down'));
      await expect(
        handleEnqueue(options, settings, inlineLibrary)
      ).rejects.toThrow('down');
      expect(saveExtractionCache).not.toHaveBeenCalled();

      await handleEnqueue(options, settings, inlineLibrary);
      expect(saveExtractionCache).toHaveBeenCalledTimes(1);
    });

    it('lists the files without enqueuing them on a dry run', async () => {
      const files = [{ fileName: 'en.json' }] as FileToUpload[];
      const saveExtractionCache = vi.fn();
      vi.mocked(collectFiles).mockResolvedValue({
        files,
        reactComponents: 2,
        inlineLibrary,
        publishMap: new Map(),
        saveExtractionCache,
      });

      await expect(
        handleEnqueue({ ...options, dryRun: true }, settings, inlineLibrary)
      ).resolves.toEqual([]);

      expect(runEnqueueWorkflow).not.toHaveBeenCalled();
      expect(warnManualReviewSetup).not.toHaveBeenCalled();
      expect(saveExtractionCache).not.toHaveBeenCalled();
      expect(logCollectedFiles).toHaveBeenCalledWith(files, 2, inlineLibrary);
    });

    it('preserves the selected inline framework through logging', async () => {
      await handleEnqueue(options, settings, inlineLibrary);

      expect(runEnqueueWorkflow).toHaveBeenCalledWith({
        files: [],
        options,
        settings,
        inlineLibrary,
      });
    });
  }
);
