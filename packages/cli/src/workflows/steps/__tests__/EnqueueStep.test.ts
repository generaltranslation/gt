import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Settings } from '../../../types/index.js';
import { EnqueueStep } from '../EnqueueStep.js';

const spinner = {
  start: vi.fn(),
  stop: vi.fn(),
};

vi.mock('../../../console/logger.js', () => ({
  logger: {
    createSpinner: vi.fn(() => spinner),
  },
}));

vi.mock('../../../console/logging.js', () => ({
  logErrorAndExit: vi.fn((message: string) => {
    throw new Error(message);
  }),
}));

describe('EnqueueStep', () => {
  const gt = {
    translateFiles: vi.fn(),
  };

  const settings = {
    defaultLocale: 'en',
    locales: ['es'],
    stageTranslations: false,
  } as Settings;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not call the enqueue API when there are no files to enqueue', async () => {
    const step = new EnqueueStep(gt, settings);

    const result = await step.run([]);

    expect(result).toEqual([]);
    expect(gt.translateFiles).not.toHaveBeenCalled();
    expect(spinner.start).not.toHaveBeenCalled();
    expect(spinner.stop).not.toHaveBeenCalled();
  });

  it('returns the file translation jobs and ignores other job types', async () => {
    const fileJob = {
      id: 'job-1',
      status: 'queued',
      subject: {
        type: 'file_translation',
        branchId: 'branch-id',
        fileId: 'file-id',
        versionId: 'version-id',
        locale: 'es',
      },
    };
    gt.translateFiles.mockResolvedValue({
      jobs: [
        fileJob,
        { id: 'job-2', status: 'queued', subject: { type: 'search_index' } },
      ],
    });
    const files = [
      {
        branchId: 'branch-id',
        fileId: 'file-id',
        versionId: 'version-id',
        fileName: 'messages.json',
        fileFormat: 'JSON' as const,
      },
    ];
    const step = new EnqueueStep(gt, settings, true);

    const result = await step.run(files);

    expect(gt.translateFiles).toHaveBeenCalledWith(files, {
      sourceLocale: 'en',
      targetLocales: ['es'],
      modelProvider: undefined,
      force: true,
    });
    expect(result).toEqual([fileJob]);
  });

  describe('when the request fails', () => {
    const files = [
      {
        branchId: 'branch-id',
        fileId: 'file-id',
        versionId: 'version-id',
        fileName: 'messages.json',
        fileFormat: 'JSON' as const,
      },
    ];
    const timeoutError = Object.assign(
      new Error('Request timed out after 60000ms'),
      { name: 'TimeoutError' }
    );

    it('says the translations may still have been queued after a timeout', async () => {
      gt.translateFiles.mockRejectedValue(timeoutError);

      await expect(new EnqueueStep(gt, settings).run(files)).rejects.toThrow(
        'gt Error: The request to enqueue translations timed out. The translations may still have been queued on the server. Run the command again later to collect them. Details: TimeoutError: Request timed out after 60000ms.'
      );
      expect(spinner.stop).toHaveBeenCalledTimes(1);
    });

    it('does not suggest repeating --force after a timeout', async () => {
      gt.translateFiles.mockRejectedValue(timeoutError);

      await expect(
        new EnqueueStep(gt, settings, true).run(files)
      ).rejects.toThrow('with --force-download instead of --force');
    });

    it('leaves other errors to the workflow', async () => {
      const error = new Error('server down');
      gt.translateFiles.mockRejectedValue(error);

      await expect(new EnqueueStep(gt, settings).run(files)).rejects.toBe(
        error
      );
    });
  });
});
