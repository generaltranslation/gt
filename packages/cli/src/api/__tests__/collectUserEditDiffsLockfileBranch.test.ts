import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import os from 'node:os';
import { collectAndSendUserEditDiffs } from '../collectUserEditDiffs.js';
import { createMockSettings } from '../__mocks__/settings.js';
import { saveEveryDiff } from '../__mocks__/saveEveryDiff.js';
import { logger } from '../../console/logger.js';
import { clearWarnings, getWarnings } from '../../state/translateWarnings.js';
import { hashStringSync } from '../../utils/hash.js';
import type { FileReference } from 'generaltranslation';
import type { DownloadedVersionsV1 } from '../../fs/config/downloadedVersions.js';

const api = vi.hoisted(() => ({
  queryFiles: vi.fn(),
  queryFilesContent: vi.fn(),
  overwriteTranslations: vi.fn(),
}));
vi.mock('../../utils/api.js', () => ({
  requireProject: () => api,
  resolveCanonicalLocale: (locale: string) => locale,
}));

const FILE_NAME = 'docs/doc.md';
const SERVER_CONTENT = '# title\n\nbody\n';
const EDITED_CONTENT = '# title\n\nbody edited\n';

describe('collectAndSendUserEditDiffs - lockfile branch selection', () => {
  const originalCwd = process.cwd();
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'gt-edit-branch-'))
    );
    process.chdir(tempDir);
    vi.clearAllMocks();
    clearWarnings();
    saveEveryDiff(api.overwriteTranslations);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  const buildSettings = () =>
    createMockSettings({
      configDirectory: tempDir,
      config: path.join(tempDir, 'gt.config.json'),
      defaultLocale: 'en',
      locales: ['ja'],
      files: {
        resolvedPaths: { md: [path.join(tempDir, FILE_NAME)] },
        placeholderPaths: {
          md: [path.join(tempDir, 'docs', '[locale]', 'doc.md')],
        },
        transformPaths: {},
      },
    });

  const writeLocal = () => {
    writeFile(EDITED_CONTENT);
  };

  const writeFile = (content: string) => {
    const outputPath = path.join(tempDir, 'docs', 'ja', 'doc.md');
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, content);
  };

  /**
   * A v1 lockfile keeps every branch it has ever seen. The stale branch is
   * listed first, as it is in the report that motivated this test.
   */
  const writeLockFile = () => {
    writeLockFileWithHash();
  };

  /** The current branch records a hash the edited file no longer matches. */
  const writeLockFileWithHash = (postProcessHash?: string) => {
    const lockfile: DownloadedVersionsV1 = {
      version: 1,
      entries: {
        'stale-branch': {
          file1: {
            'version-stale': {
              ja: { updatedAt: '2026-01-01T00:00:00.000Z' },
            },
          },
        },
        'branch-1': {
          file1: {
            'version-current': {
              ja: {
                updatedAt: '2026-11-01T00:00:00.000Z',
                ...(postProcessHash ? { postProcessHash } : {}),
              },
            },
          },
        },
      },
    };
    fs.writeFileSync(
      path.join(tempDir, 'gt-lock.json'),
      JSON.stringify(lockfile, null, 2)
    );
  };

  const filesUnderTest = (): FileReference[] =>
    [
      {
        fileName: FILE_NAME,
        fileFormat: 'MD',
        branchId: 'branch-1',
        fileId: 'file1',
        versionId: 'version-current',
      },
    ] as FileReference[];

  type Selector = {
    branchId: string;
    fileId: string;
    versionId: string;
    locale: string;
  };

  const mockServerForCurrentVersion = () => {
    // Answers only for the version the current branch actually downloaded.
    api.queryFiles.mockImplementation(async (selectors: Selector[]) => ({
      results: selectors.map((selector) =>
        selector.versionId === 'version-current'
          ? {
              ...selector,
              status: 'found',
              completedAt: '2026-11-01T00:00:00.000Z',
            }
          : { ...selector, status: 'not_found' }
      ),
    }));
    api.queryFilesContent.mockImplementation(async (selectors: Selector[]) => ({
      results: selectors.map((selector) => ({
        ...selector,
        status: 'ready',
        fileFormat: 'MD',
        data: SERVER_CONTENT,
      })),
    }));
  };

  const queriedVersionIds = () =>
    (api.queryFiles.mock.calls[0][0] as Selector[]).map(
      (file) => file.versionId
    );

  it('diffs against the branch its files belong to, not the first branch in the lockfile', async () => {
    const settings = buildSettings();
    writeLockFile();
    writeLocal();
    mockServerForCurrentVersion();

    const { saved } = await collectAndSendUserEditDiffs(
      filesUnderTest(),
      settings
    );

    expect(api.queryFiles).toHaveBeenCalledTimes(1);
    expect(queriedVersionIds()).toEqual(['version-current']);
    expect(api.overwriteTranslations).toHaveBeenCalledTimes(1);
    const [diffs] = api.overwriteTranslations.mock.calls[0];
    expect(diffs).toHaveLength(1);
    expect(diffs[0].versionId).toBe('version-current');
    // The API takes the edited text, not a unified diff of it.
    expect(diffs[0].content).toBe(EDITED_CONTENT);
    expect(saved).toHaveLength(1);
  });

  it('uses the branch resolved for this run, not one persisted by an earlier run', async () => {
    // `_branchId` is persisted into the config by an earlier translation, so it
    // can name a different branch than the one resolved for this invocation.
    const settings = {
      ...buildSettings(),
      _branchId: 'stale-branch',
    };
    writeLockFile();
    writeLocal();
    mockServerForCurrentVersion();

    const { saved } = await collectAndSendUserEditDiffs(
      filesUnderTest(),
      settings
    );

    expect(queriedVersionIds()).toEqual(['version-current']);
    expect(api.overwriteTranslations).toHaveBeenCalledTimes(1);
    expect(saved).toHaveLength(1);
    expect(settings._branchId).toBe('stale-branch');
  });

  it('warns when a known local edit has no server version to compare against', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const settings = buildSettings();
    // A recorded hash the edited file no longer matches makes the edit known.
    writeLockFileWithHash(hashStringSync(SERVER_CONTENT));
    writeLocal();
    // The server holds no copy of the version the lockfile records.
    api.queryFiles.mockImplementation(async (selectors: Selector[]) => ({
      results: selectors.map((selector) => ({
        ...selector,
        status: 'not_found',
      })),
    }));
    api.queryFilesContent.mockResolvedValue({ results: [] });

    await collectAndSendUserEditDiffs(filesUnderTest(), settings);

    expect(api.overwriteTranslations).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    const [message] = warn.mock.calls[0];
    expect(String(message)).toContain('ja');
    expect(String(message)).toContain('could not be compared');
    expect(getWarnings()).toContainEqual(
      expect.objectContaining({ category: 'skipped_file' })
    );
    warn.mockRestore();
  });

  it('stays quiet when the local file matches the recorded hash', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const settings = buildSettings();
    writeFile(SERVER_CONTENT);
    writeLockFileWithHash(hashStringSync(SERVER_CONTENT));

    await collectAndSendUserEditDiffs(filesUnderTest(), settings);

    expect(api.queryFiles).not.toHaveBeenCalled();
    expect(api.overwriteTranslations).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
