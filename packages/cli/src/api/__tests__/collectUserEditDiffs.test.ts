import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import os from 'node:os';
import { collectAndSendUserEditDiffs } from '../collectUserEditDiffs.js';
import { createMockSettings } from '../__mocks__/settings.js';
import { api } from '../../utils/api.js';
import { getGitUnifiedDiff } from '../../utils/gitDiff.js';
import { hashStringSync } from '../../utils/hash.js';
import {
  readLockfile,
  DownloadedVersionsV1,
} from '../../fs/config/downloadedVersions.js';
import { createFileMapping } from '../../formats/files/fileMapping.js';
import { TEMPLATE_FILE_NAME } from '../../utils/constants.js';
import { clearWarnings, getWarnings } from '../../state/translateWarnings.js';
import {
  parseXcstringsCatalog,
  serializeXcstringsSlice,
  sliceTranslationCatalog,
} from '../../formats/xcstrings/parseXcstrings.js';
import type { FileReference } from 'generaltranslation/types';

vi.mock('../../utils/api.js', () => ({
  api: {
    queryFileData: vi.fn(),
    downloadFileBatch: vi.fn(),
    submitUserEditDiffs: vi.fn(),
    resolveCanonicalLocale: vi.fn((locale: string) => locale),
  },
}));

vi.mock('../../utils/gitDiff.js', () => ({
  getGitUnifiedDiff: vi.fn(),
}));

describe('collectAndSendUserEditDiffs', () => {
  const originalCwd = process.cwd();
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'gt-lock-'))
    );
    process.chdir(tempDir);
    vi.clearAllMocks();
    clearWarnings();
  });

  afterEach(() => {
    process.chdir(originalCwd);
    fs.rmSync(tempDir, { recursive: true, force: true });
    vi.resetAllMocks();
  });

  const buildSettings = () =>
    createMockSettings({
      configDirectory: tempDir,
      config: path.join(tempDir, 'gt.config.json'),
      defaultLocale: 'en',
      locales: ['en', 'ja'],
      _branchId: 'branch1',
      files: {
        resolvedPaths: {
          md: [path.join(tempDir, 'docs', 'doc.md')],
        },
        placeholderPaths: {
          md: [path.join(tempDir, 'docs', '[locale]', 'doc.md')],
        },
        transformPaths: {},
      },
    });

  const writeLockFile = (content: DownloadedVersionsV1) => {
    fs.writeFileSync(
      path.join(tempDir, 'gt-lock.json'),
      JSON.stringify(content, null, 2)
    );
  };

  it('skips submitting diffs when local file hash matches postprocessed hash', async () => {
    const settings = buildSettings();
    const translatedPath = path.join(tempDir, 'docs', 'ja', 'doc.md');
    fs.mkdirSync(path.dirname(translatedPath), { recursive: true });
    const translatedContent = '# heading\n\nbody\n';
    fs.writeFileSync(translatedPath, translatedContent);

    // Seed lock file with matching postprocess hash
    writeLockFile({
      version: 1,
      entries: {
        branch1: {
          file1: {
            version1: {
              ja: {
                updatedAt: new Date().toISOString(),
                postProcessHash: hashStringSync(translatedContent),
              },
            },
          },
        },
      },
    });

    const files: FileReference[] = [
      {
        fileName: 'docs/doc.md',
        fileFormat: 'MD',
        branchId: 'branch1',
        fileId: 'file1',
        versionId: 'version1',
      },
    ];

    const { entryMap } = readLockfile(settings);
    const entry = entryMap.get('file1');
    expect(entry?.translations?.ja?.postProcessHash).toBeDefined();

    await collectAndSendUserEditDiffs(files, settings);

    expect(api.queryFileData).not.toHaveBeenCalled();
    expect(api.downloadFileBatch).not.toHaveBeenCalled();
    expect(api.submitUserEditDiffs).not.toHaveBeenCalled();
  });

  it('submits diffs when local file hash differs from postprocessed hash', async () => {
    const settings = buildSettings();
    const mapping = createFileMapping(
      settings.files.resolvedPaths,
      settings.files.placeholderPaths,
      settings.files.transformPaths,
      settings.files.transformFormats,
      settings.locales,
      settings.defaultLocale
    );
    expect(mapping.ja['docs/doc.md']).toBe('docs/ja/doc.md');

    const translatedPath = path.join(tempDir, 'docs', 'ja', 'doc.md');
    fs.mkdirSync(path.dirname(translatedPath), { recursive: true });
    fs.writeFileSync(translatedPath, 'changed content');

    // Lock file has different hash
    writeLockFile({
      version: 1,
      entries: {
        branch1: {
          file1: {
            version1: {
              ja: {
                updatedAt: new Date().toISOString(),
                postProcessHash: hashStringSync('original content'),
              },
            },
          },
        },
      },
    });

    vi.mocked(api.queryFileData).mockResolvedValue({
      translatedFiles: [
        {
          branchId: 'branch1',
          fileId: 'file1',
          versionId: 'version1',
          locale: 'ja',
          completedAt: new Date().toISOString(),
        },
      ],
    });

    vi.mocked(api.downloadFileBatch).mockResolvedValue({
      files: [
        {
          branchId: 'branch1',
          fileId: 'file1',
          versionId: 'version1',
          locale: 'ja',
          data: 'server content',
        },
      ],
    });

    vi.mocked(getGitUnifiedDiff).mockResolvedValue('mock-diff');

    const files: FileReference[] = [
      {
        fileName: 'docs/doc.md',
        fileFormat: 'MD',
        branchId: 'branch1',
        fileId: 'file1',
        versionId: 'version1',
      },
    ];

    await collectAndSendUserEditDiffs(files, settings);

    expect(api.queryFileData).toHaveBeenCalledTimes(1);
    expect(api.downloadFileBatch).toHaveBeenCalledTimes(1);
    expect(getGitUnifiedDiff).toHaveBeenCalledTimes(1);
    expect(api.submitUserEditDiffs).toHaveBeenCalledTimes(1);
  });

  it('uses the latest downloaded version when the uploaded version has changed', async () => {
    const settings = buildSettings();
    const translatedPath = path.join(tempDir, 'docs', 'ja', 'doc.md');
    fs.mkdirSync(path.dirname(translatedPath), { recursive: true });
    fs.writeFileSync(translatedPath, 'changed content');

    // Lock file only knows about version1, but uploaded file reports version2
    writeLockFile({
      version: 1,
      entries: {
        branch1: {
          file1: {
            version1: {
              ja: {
                updatedAt: new Date().toISOString(),
                postProcessHash: hashStringSync('original content'),
              },
            },
          },
        },
      },
    });

    vi.mocked(api.queryFileData).mockResolvedValue({
      translatedFiles: [
        {
          branchId: 'branch1',
          fileId: 'file1',
          versionId: 'version1',
          locale: 'ja',
          completedAt: new Date().toISOString(),
        },
      ],
    });

    vi.mocked(api.downloadFileBatch).mockResolvedValue({
      files: [
        {
          branchId: 'branch1',
          fileId: 'file1',
          versionId: 'version1',
          locale: 'ja',
          data: 'server content',
        },
      ],
    });

    vi.mocked(getGitUnifiedDiff).mockResolvedValue('mock-diff');

    const files: FileReference[] = [
      {
        fileName: 'docs/doc.md',
        fileFormat: 'MD',
        branchId: 'branch1',
        fileId: 'file1',
        versionId: 'version2',
      },
    ];

    await collectAndSendUserEditDiffs(files, settings);

    expect(api.queryFileData).toHaveBeenCalledTimes(1);
    expect(
      vi.mocked(api.queryFileData).mock.calls[0][0].translatedFiles[0].versionId
    ).toBe('version1');
    expect(api.downloadFileBatch).toHaveBeenCalledTimes(1);
    expect(api.submitUserEditDiffs).toHaveBeenCalledTimes(1);
  });

  it('reports an edit whose diff could not be computed', async () => {
    const settings = buildSettings();
    const translatedPath = path.join(tempDir, 'docs', 'ja', 'doc.md');
    fs.mkdirSync(path.dirname(translatedPath), { recursive: true });
    fs.writeFileSync(translatedPath, 'changed content');
    writeLockFile({
      version: 1,
      entries: {
        branch1: {
          file1: { version1: { ja: { updatedAt: new Date().toISOString() } } },
        },
      },
    });
    vi.mocked(api.queryFileData).mockResolvedValue({
      translatedFiles: [
        {
          branchId: 'branch1',
          fileId: 'file1',
          versionId: 'version1',
          locale: 'ja',
          completedAt: new Date().toISOString(),
        },
      ],
    });
    vi.mocked(api.downloadFileBatch).mockResolvedValue({
      files: [
        {
          branchId: 'branch1',
          fileId: 'file1',
          versionId: 'version1',
          locale: 'ja',
          data: 'server content',
        },
      ],
    });
    vi.mocked(getGitUnifiedDiff).mockRejectedValue(new Error('git failed'));

    const hadDiffs = await collectAndSendUserEditDiffs(
      [
        {
          fileName: 'docs/doc.md',
          fileFormat: 'MD',
          branchId: 'branch1',
          fileId: 'file1',
          versionId: 'version1',
        },
      ],
      settings
    );

    expect(hadDiffs).toBe(false);
    expect(api.submitUserEditDiffs).not.toHaveBeenCalled();
    expect(getWarnings()).toEqual([
      {
        category: 'skipped_file',
        fileName: 'docs/ja/doc.md',
        reason:
          'the edit could not be compared with the stored translation (git failed)',
      },
    ]);
  });

  describe('GT JSON translations', () => {
    // The platform stores keys in its own order and a download writes them
    // sorted, so the two sides differ in order on every file.
    const STORED = JSON.stringify({ b: 'B', a: 'A', c: { e: 'E', d: 'D' } });
    const sorted = (a: string) =>
      JSON.stringify({ a, b: 'B', c: { d: 'D', e: 'E' } }, null, 2);

    const runWithLocal = async (local: string) => {
      const settings = createMockSettings({
        configDirectory: tempDir,
        config: path.join(tempDir, 'gt.config.json'),
        defaultLocale: 'en',
        locales: ['en', 'ja'],
        _branchId: 'branch1',
        files: {
          resolvedPaths: {},
          placeholderPaths: { gt: path.join(tempDir, '[locale].json') },
          transformPaths: {},
        },
      });
      fs.writeFileSync(path.join(tempDir, 'ja.json'), local);
      writeLockFile({
        version: 1,
        entries: {
          branch1: {
            file1: {
              version1: { ja: { updatedAt: new Date().toISOString() } },
            },
          },
        },
      });
      vi.mocked(api.queryFileData).mockResolvedValue({
        translatedFiles: [
          {
            branchId: 'branch1',
            fileId: 'file1',
            versionId: 'version1',
            locale: 'ja',
            completedAt: new Date().toISOString(),
          },
        ],
      });
      vi.mocked(api.downloadFileBatch).mockResolvedValue({
        files: [
          {
            branchId: 'branch1',
            fileId: 'file1',
            versionId: 'version1',
            locale: 'ja',
            fileFormat: 'GTJSON',
            data: STORED,
          },
        ],
      } as Awaited<ReturnType<typeof api.downloadFileBatch>>);
      let comparedBaseline: string | undefined;
      vi.mocked(getGitUnifiedDiff).mockImplementation(async (serverPath) => {
        comparedBaseline = fs.readFileSync(serverPath, 'utf8');
        return 'mock-diff';
      });

      await collectAndSendUserEditDiffs(
        [
          {
            fileName: TEMPLATE_FILE_NAME,
            fileFormat: 'GTJSON',
            branchId: 'branch1',
            fileId: 'file1',
            versionId: 'version1',
          },
        ],
        settings
      );
      return comparedBaseline;
    };

    it('diffs an edit against the stored translation in the order a download writes', async () => {
      expect(await runWithLocal(sorted('A edited'))).toBe(sorted('A'));
      expect(api.submitUserEditDiffs).toHaveBeenCalledTimes(1);
    });

    it('submits nothing when only the key order differs from the stored translation', async () => {
      expect(await runWithLocal(sorted('A'))).toBeUndefined();
      expect(api.submitUserEditDiffs).not.toHaveBeenCalled();
    });
  });

  describe('Apple .xcstrings catalogs', () => {
    const CATALOG = 'App/Localizable.xcstrings';
    const unit = (value: string) => ({
      stringUnit: { state: 'translated', value },
    });
    const catalog = (deGreeting: string) => ({
      sourceLanguage: 'en',
      version: '1.0',
      strings: {
        Save: {},
        greeting: {
          comment: 'Home screen',
          localizations: {
            de: unit(deGreeting),
            en: unit('Hello'),
            fr: unit('Bonjour'),
          },
        },
        farewell: {
          localizations: { en: unit('Bye'), fr: unit('Au revoir') },
        },
      },
    });
    const pinned = (content: object) => JSON.stringify(content, null, 2) + '\n';
    const slice = (content: string, locale: string) =>
      serializeXcstringsSlice(
        sliceTranslationCatalog(parseXcstringsCatalog(content), locale)!
      );
    /** A download as the server returns it: the source slice plus the locale. */
    const served = (locale: string, values: Record<string, string>) =>
      JSON.stringify({
        sourceLanguage: 'en',
        version: '1.0',
        strings: {
          Save: {},
          greeting: {
            comment: 'Home screen',
            localizations: {
              en: unit('Hello'),
              ...(values.greeting && { [locale]: unit(values.greeting) }),
            },
          },
          farewell: {
            localizations: {
              en: unit('Bye'),
              ...(values.farewell && { [locale]: unit(values.farewell) }),
            },
          },
        },
      });
    const reference: FileReference = {
      fileName: CATALOG,
      fileFormat: 'XCSTRINGS',
      branchId: 'branch1',
      fileId: 'file1',
      versionId: 'version1',
    };

    const buildCatalogSettings = () => {
      const catalogPath = path.join(tempDir, CATALOG);
      return createMockSettings({
        configDirectory: tempDir,
        config: path.join(tempDir, 'gt.config.json'),
        defaultLocale: 'en',
        locales: ['de', 'fr'],
        _branchId: 'branch1',
        files: {
          resolvedPaths: { xcstrings: [catalogPath] },
          placeholderPaths: { xcstrings: [catalogPath] },
          transformPaths: {},
        },
      });
    };
    const writeCatalog = (content: string) => {
      fs.mkdirSync(path.join(tempDir, 'App'), { recursive: true });
      fs.writeFileSync(path.join(tempDir, CATALOG), content);
    };
    /** The lockfile as translate leaves it: each locale's slice hash under it. */
    const writeLockHashes = (hashes: Record<string, string>) => {
      writeLockFile({
        version: 1,
        entries: {
          branch1: {
            file1: {
              version1: Object.fromEntries(
                Object.entries(hashes).map(([locale, postProcessHash]) => [
                  locale,
                  { updatedAt: new Date().toISOString(), postProcessHash },
                ])
              ),
            },
          },
        },
      });
    };
    /** The server holds the catalog's translations as they were downloaded. */
    const serveTranslations = () => {
      vi.mocked(api.queryFileData).mockImplementation(async (body) => ({
        translatedFiles: (body.translatedFiles ?? []).map((file) => ({
          ...file,
          completedAt: new Date().toISOString(),
        })),
      }));
      vi.mocked(api.downloadFileBatch).mockImplementation(async (files) => ({
        files: files.map((file) => ({
          id: `translation-${file.locale}`,
          branchId: 'branch1',
          fileId: 'file1',
          versionId: 'version1',
          locale: file.locale,
          fileFormat: 'XCSTRINGS' as const,
          data:
            file.locale === 'de'
              ? served('de', { greeting: 'Hallo' })
              : served('fr', { greeting: 'Bonjour', farewell: 'Au revoir' }),
          metadata: {},
        })),
        count: files.length,
      }));
    };
    const queriedLocales = () =>
      vi
        .mocked(api.queryFileData)
        .mock.calls[0][0].translatedFiles?.map((file) => file.locale);

    it('skips every locale while each slice still hashes to its recorded post-process hash', async () => {
      const settings = buildCatalogSettings();
      const content = pinned(catalog('Hallo'));
      writeCatalog(content);
      writeLockHashes({
        de: hashStringSync(slice(content, 'de')),
        fr: hashStringSync(slice(content, 'fr')),
      });

      await collectAndSendUserEditDiffs([reference], settings);

      expect(api.queryFileData).not.toHaveBeenCalled();
      expect(api.downloadFileBatch).not.toHaveBeenCalled();
      expect(api.submitUserEditDiffs).not.toHaveBeenCalled();
    });

    it('submits nothing when the catalog was only re-saved in another layout', async () => {
      const settings = buildCatalogSettings();
      const pristine = pinned(catalog('Hallo'));
      writeLockHashes({
        de: hashStringSync(slice(pristine, 'de')),
        fr: hashStringSync(slice(pristine, 'fr')),
      });
      // The same content as Xcode lays it out
      writeCatalog(JSON.stringify(catalog('Hallo'), null, 4));

      await collectAndSendUserEditDiffs([reference], settings);

      // Each slice still hashes to its recorded hash, so no locale is checked
      expect(api.queryFileData).not.toHaveBeenCalled();
      expect(getGitUnifiedDiff).not.toHaveBeenCalled();
      expect(api.submitUserEditDiffs).not.toHaveBeenCalled();
    });

    it('submits one slice diff for the edited locale and nothing for the others', async () => {
      const settings = buildCatalogSettings();
      const pristine = pinned(catalog('Hallo'));
      writeLockHashes({
        de: hashStringSync(slice(pristine, 'de')),
        fr: hashStringSync(slice(pristine, 'fr')),
      });
      // One de string edited by hand
      const edited = JSON.stringify(catalog('Hallo!'));
      writeCatalog(edited);
      serveTranslations();
      const { getGitUnifiedDiff: realGitUnifiedDiff } = await vi.importActual<
        typeof import('../../utils/gitDiff.js')
      >('../../utils/gitDiff.js');
      vi.mocked(getGitUnifiedDiff).mockImplementation(realGitUnifiedDiff);

      await collectAndSendUserEditDiffs([reference], settings);

      // Only the de slice changed, so only de is checked against the server
      expect(queriedLocales()).toEqual(['de']);
      expect(getGitUnifiedDiff).toHaveBeenCalledTimes(1);
      expect(api.submitUserEditDiffs).toHaveBeenCalledTimes(1);
      const { diffs } = vi.mocked(api.submitUserEditDiffs).mock.calls[0][0];
      expect(diffs).toHaveLength(1);
      expect(diffs[0]).toMatchObject({
        fileName: CATALOG,
        locale: 'de',
        fileId: 'file1',
        versionId: 'version1',
      });
      // The submitted content is the de slice, not the whole catalog
      expect(diffs[0].localContent).toBe(slice(edited, 'de'));
      // The diff is slice against slice: the one edited value and nothing else
      const lines = diffs[0].diff.split('\n');
      expect(
        lines.filter((line) => line.startsWith('-') && !line.startsWith('---'))
      ).toEqual([expect.stringContaining('"Hallo"')]);
      expect(
        lines.filter((line) => line.startsWith('+') && !line.startsWith('+++'))
      ).toEqual([expect.stringContaining('"Hallo!"')]);
    });

    it('submits the locale slice against a baseline of nothing when the server payload carries nothing for the locale', async () => {
      const settings = buildCatalogSettings();
      // de written by hand into a catalog the server holds no de for
      const local = pinned(catalog('Hallo'));
      writeCatalog(local);
      writeLockHashes({ de: hashStringSync('stale') });

      vi.mocked(api.queryFileData).mockResolvedValue({
        translatedFiles: [
          {
            branchId: 'branch1',
            fileId: 'file1',
            versionId: 'version1',
            locale: 'de',
            completedAt: new Date().toISOString(),
          },
        ],
      });
      vi.mocked(api.downloadFileBatch).mockResolvedValue({
        files: [
          {
            id: 'translation-de',
            branchId: 'branch1',
            fileId: 'file1',
            versionId: 'version1',
            locale: 'de',
            fileFormat: 'XCSTRINGS',
            // The source slice with no de in it
            data: served('de', {}),
            metadata: {},
          },
        ],
        count: 1,
      });
      const { getGitUnifiedDiff: realGitUnifiedDiff } = await vi.importActual<
        typeof import('../../utils/gitDiff.js')
      >('../../utils/gitDiff.js');
      vi.mocked(getGitUnifiedDiff).mockImplementation(realGitUnifiedDiff);

      await collectAndSendUserEditDiffs([reference], settings);

      expect(api.submitUserEditDiffs).toHaveBeenCalledTimes(1);
      const { diffs } = vi.mocked(api.submitUserEditDiffs).mock.calls[0][0];
      expect(diffs.map((diff) => diff.locale)).toEqual(['de']);
      expect(diffs[0].localContent).toBe(slice(local, 'de'));
      // The diff adds the hand-written slice to a catalog with no entries
      const lines = diffs[0].diff.split('\n');
      expect(
        lines.filter((line) => line.startsWith('-') && !line.startsWith('---'))
      ).toEqual(['-  "strings": {}']);
      expect(
        lines.filter((line) => line.startsWith('+') && !line.startsWith('+++'))
      ).toContainEqual(expect.stringContaining('"Hallo"'));
    });

    it('reports a payload that is not a catalog and still checks the other locales', async () => {
      const settings = buildCatalogSettings();
      writeLockHashes({
        de: hashStringSync('stale'),
        fr: hashStringSync('stale'),
      });
      // One fr string edited by hand
      const edited = catalog('Hallo');
      edited.strings.farewell.localizations.fr = unit('Adieu');
      writeCatalog(JSON.stringify(edited));
      serveTranslations();
      // de, checked first, comes back as something other than a catalog
      vi.mocked(api.downloadFileBatch).mockImplementation(async (files) => ({
        files: files.map((file) => ({
          id: `translation-${file.locale}`,
          branchId: 'branch1',
          fileId: 'file1',
          versionId: 'version1',
          locale: file.locale,
          fileFormat: 'XCSTRINGS' as const,
          data:
            file.locale === 'de'
              ? 'not a catalog'
              : served('fr', { greeting: 'Bonjour', farewell: 'Au revoir' }),
          metadata: {},
        })),
        count: files.length,
      }));
      const { getGitUnifiedDiff: realGitUnifiedDiff } = await vi.importActual<
        typeof import('../../utils/gitDiff.js')
      >('../../utils/gitDiff.js');
      vi.mocked(getGitUnifiedDiff).mockImplementation(realGitUnifiedDiff);

      await collectAndSendUserEditDiffs([reference], settings);

      expect(queriedLocales()).toEqual(['de', 'fr']);
      expect(getWarnings()).toEqual([
        {
          category: 'skipped_file',
          fileName: CATALOG,
          reason: expect.stringContaining('Invalid .xcstrings content'),
        },
      ]);
      expect(api.submitUserEditDiffs).toHaveBeenCalledTimes(1);
      const { diffs } = vi.mocked(api.submitUserEditDiffs).mock.calls[0][0];
      expect(diffs.map((diff) => diff.locale)).toEqual(['fr']);
      expect(diffs[0].localContent).toBe(slice(JSON.stringify(edited), 'fr'));
    });
  });

  describe('Mintlify docs.json with languages split into $ref files', () => {
    const served = (tab: string, group: string) =>
      JSON.stringify(
        {
          '/navigation/languages': {
            '/0': { '/tabs/0/pages/0/group': group, '/tabs/0/tab': tab },
          },
        },
        null,
        2
      );

    const nav = (tab: string, group: string) => ({
      tabs: [{ tab, pages: [{ group, pages: ['docs/start'] }] }],
    });

    // The fr $ref file never exists: another locale's unreadable ref must
    // not affect what happens to ja.
    const run = async (
      jaNav: object | undefined,
      serverData: string,
      extraLanguages: object[] = [],
      extraRoot: object = {}
    ) => {
      const docsPath = path.join(tempDir, 'docs.json');
      fs.mkdirSync(path.join(tempDir, 'config', 'ja'), { recursive: true });
      fs.writeFileSync(
        docsPath,
        JSON.stringify({
          ...extraRoot,
          navigation: {
            languages: [
              { language: 'en', $ref: './config/nav.json' },
              { language: 'ja', $ref: './config/ja/nav.json' },
              { language: 'fr', $ref: './config/fr/nav.json' },
              ...extraLanguages,
            ],
          },
        })
      );
      fs.writeFileSync(
        path.join(tempDir, 'config', 'nav.json'),
        JSON.stringify(nav('Get Started', 'Basics'))
      );
      if (jaNav) {
        fs.writeFileSync(
          path.join(tempDir, 'config', 'ja', 'nav.json'),
          JSON.stringify(jaNav)
        );
      }
      writeLockFile({
        version: 1,
        entries: {
          branch1: {
            file1: {
              version1: {
                ja: {
                  updatedAt: new Date().toISOString(),
                  postProcessHash: hashStringSync('downloaded'),
                },
              },
            },
          },
        },
      });
      const translation = {
        branchId: 'branch1',
        fileId: 'file1',
        versionId: 'version1',
        locale: 'ja',
      };
      vi.mocked(api.queryFileData).mockResolvedValue({
        translatedFiles: [
          { ...translation, completedAt: new Date().toISOString() },
        ],
      });
      vi.mocked(api.downloadFileBatch).mockResolvedValue({
        files: [{ ...translation, data: serverData, fileFormat: 'JSON' }],
      });
      vi.mocked(getGitUnifiedDiff).mockResolvedValue('mock-diff');

      const settings = createMockSettings({
        configDirectory: tempDir,
        config: path.join(tempDir, 'gt.config.json'),
        defaultLocale: 'en',
        locales: ['en', 'ja'],
        _branchId: 'branch1',
        files: {
          resolvedPaths: { json: [docsPath] },
          placeholderPaths: { json: [docsPath] },
          transformPaths: {},
        },
        options: {
          jsonSchema: {
            './docs.json': {
              resolveRefs: true,
              composite: {
                '$.navigation.languages': {
                  type: 'array',
                  key: '$.language',
                  splitEntries: true,
                  include: ['$..group', '$..tab'],
                },
              },
            },
          },
        },
      });
      await collectAndSendUserEditDiffs(
        [
          {
            fileName: 'docs.json',
            fileFormat: 'JSON',
            branchId: 'branch1',
            fileId: 'file1',
            versionId: 'version1',
          },
        ],
        settings
      );
    };

    it('submits the values read through the locale $ref when the nav was edited', async () => {
      await run(nav('はじめに', '基礎'), served('はじめに', '基本'));

      expect(api.submitUserEditDiffs).toHaveBeenCalledTimes(1);
      const { diffs } = vi.mocked(api.submitUserEditDiffs).mock.calls[0][0];
      expect(diffs).toHaveLength(1);
      expect(JSON.parse(diffs[0].localContent)).toEqual(
        JSON.parse(served('はじめに', '基礎'))
      );
    });

    it('submits nothing when the nav behind the $ref matches the stored translation', async () => {
      await run(nav('はじめに', '基本'), served('はじめに', '基本'));

      expect(api.submitUserEditDiffs).not.toHaveBeenCalled();
      expect(getWarnings()).toEqual([]);
    });

    it.each([
      {
        name: 'the locale $ref file is missing',
        jaNav: undefined,
        reason: 'these $ref files could not be read: ./config/ja/nav.json',
      },
      {
        name: 'a nested $ref is missing beside values that can be read',
        jaNav: { tabs: [{ tab: 'はじめに', $ref: './missing.json' }] },
        reason: 'these $ref files could not be read: ./missing.json',
      },
      {
        name: 'an entry keeps its locale key inside a missing $ref',
        jaNav: nav('はじめに', '基礎'),
        extraLanguages: [{ $ref: './config/ja/api.json' }],
        reason: 'these $ref files could not be read: ./config/ja/api.json',
      },
      {
        name: 'a $ref outside the language entries is missing',
        jaNav: nav('はじめに', '基礎'),
        extraRoot: { footer: { $ref: './config/footer.json' } },
        reason: 'these $ref files could not be read: ./config/footer.json',
      },
      {
        name: 'the locale has no translated values',
        jaNav: { tabs: [] },
        reason:
          'no translated values for that locale could be read from the file',
      },
    ])('keeps the stored translation when $name', async (row) => {
      const { jaNav, reason } = row;
      await run(
        jaNav,
        served('はじめに', '基本'),
        row.extraLanguages,
        row.extraRoot
      );

      expect(api.submitUserEditDiffs).not.toHaveBeenCalled();
      expect(getWarnings()).toEqual([
        { category: 'skipped_file', fileName: 'docs.json', reason },
      ]);
    });
  });
});
