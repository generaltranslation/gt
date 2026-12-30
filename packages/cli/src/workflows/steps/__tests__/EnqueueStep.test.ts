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
    const step = new EnqueueStep(gt, settings, 'translate');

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
    const step = new EnqueueStep(gt, settings, 'translate', true);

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

      await expect(
        new EnqueueStep(gt, settings, 'translate').run(files)
      ).rejects.toThrow(
        'gt Error: The request to enqueue translations timed out. The translations may still have been queued on the server. Run `gt translate` again later to collect them. Details: TimeoutError: Request timed out after 60000ms.'
      );
      expect(spinner.stop).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['translate', false, 'Run `gt translate` again later to collect them.'],
      [
        'translate',
        true,
        'Once they finish, run `gt translate` again with --force-download instead of --force to collect them without queuing them again.',
      ],
      [
        'stage',
        false,
        'Run `gt stage` again, then run `gt download` once they finish.',
      ],
      [
        'stage',
        true,
        'Run `gt stage` again without --force, then run `gt download --force-download` once they finish.',
      ],
      ['enqueue', false, 'Run `gt download` once they finish.'],
      ['enqueue', true, 'Run `gt download --force-download` once they finish.'],
    ] as const)(
      'says how to collect translations after gt %s times out (force: %s)',
      async (command, force, fix) => {
        gt.translateFiles.mockRejectedValue(timeoutError);

        await expect(
          new EnqueueStep(gt, settings, command, force).run(files)
        ).rejects.toThrow(`queued on the server. ${fix} Details:`);
      }
    );

    it('leaves other errors to the workflow', async () => {
      const error = new Error('server down');
      gt.translateFiles.mockRejectedValue(error);

      await expect(
        new EnqueueStep(gt, settings, 'translate').run(files)
      ).rejects.toBe(error);
    });
  });
});
