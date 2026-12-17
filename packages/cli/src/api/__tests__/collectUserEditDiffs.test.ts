import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import os from 'node:os';
import { collectAndSendUserEditDiffs } from '../collectUserEditDiffs.js';
import { createMockSettings } from '../__mocks__/settings.js';
import { saveEveryDiff } from '../__mocks__/saveEveryDiff.js';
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
import type { FileReference } from 'generaltranslation';

const api = vi.hoisted(() => ({
  queryFiles: vi.fn(),
  queryFilesContent: vi.fn(),
  overwriteTranslations: vi.fn(),
}));
vi.mock('../../utils/api.js', () => ({
  requireProject: () => api,
  resolveCanonicalLocale: (locale: string) => locale,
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
    saveEveryDiff(api.overwriteTranslations);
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

    expect(api.queryFiles).not.toHaveBeenCalled();
    expect(api.queryFilesContent).not.toHaveBeenCalled();
    expect(api.overwriteTranslations).not.toHaveBeenCalled();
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

    vi.mocked(api.queryFiles).mockResolvedValue({
      results: [
        {
          status: 'found',
          branchId: 'branch1',
          fileId: 'file1',
          versionId: 'version1',
          locale: 'ja',
          completedAt: new Date().toISOString(),
        },
      ],
    });

    vi.mocked(api.queryFilesContent).mockResolvedValue({
      results: [
        {
          status: 'ready',
          branchId: 'branch1',
          fileId: 'file1',
          versionId: 'version1',
          locale: 'ja',
          fileFormat: 'MD',
          data: 'server content',
        },
      ],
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

    await collectAndSendUserEditDiffs(files, settings);

    expect(api.queryFiles).toHaveBeenCalledTimes(1);
    expect(api.queryFilesContent).toHaveBeenCalledTimes(1);
    expect(api.overwriteTranslations).toHaveBeenCalledTimes(1);
  });

  it('submits a multi-megabyte single-line edit', async () => {
    const settings = buildSettings();
    const edited = 'x'.repeat(2_000_000);
    const translatedPath = path.join(tempDir, 'docs', 'ja', 'doc.md');
    fs.mkdirSync(path.dirname(translatedPath), { recursive: true });
    fs.writeFileSync(translatedPath, edited);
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
    vi.mocked(api.queryFiles).mockResolvedValue({
      results: [
        {
          status: 'found',
          branchId: 'branch1',
          fileId: 'file1',
          versionId: 'version1',
          locale: 'ja',
          completedAt: new Date().toISOString(),
        },
      ],
    });
    vi.mocked(api.queryFilesContent).mockResolvedValue({
      results: [
        {
          status: 'ready',
          branchId: 'branch1',
          fileId: 'file1',
          versionId: 'version1',
          locale: 'ja',
          fileFormat: 'MD',
          data: 'y'.repeat(2_000_000),
        },
      ],
    });

    await collectAndSendUserEditDiffs(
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

    expect(api.overwriteTranslations).toHaveBeenCalledTimes(1);
    expect(
      vi.mocked(api.overwriteTranslations).mock.calls[0][0][0].content
    ).toBe(edited);
  });

  describe('saving edits', () => {
    const files: FileReference[] = [
      {
        fileName: 'docs/doc.md',
        fileFormat: 'MD',
        branchId: 'branch1',
        fileId: 'file1',
        versionId: 'version1',
      },
    ];

    /** A ja translation edited on disk to `localContent` since its download. */
    const editTranslation = (localContent: string) => {
      const translatedPath = path.join(tempDir, 'docs', 'ja', 'doc.md');
      fs.mkdirSync(path.dirname(translatedPath), { recursive: true });
      fs.writeFileSync(translatedPath, localContent);
      writeLockFile({
        version: 1,
        entries: {
          branch1: {
            file1: {
              version1: {
                ja: {
                  updatedAt: new Date().toISOString(),
                  postProcessHash: hashStringSync('server content'),
                },
              },
            },
          },
        },
      });
      const selector = {
        branchId: 'branch1',
        fileId: 'file1',
        versionId: 'version1',
        locale: 'ja',
      };
      vi.mocked(api.queryFiles).mockResolvedValue({
        results: [
          { ...selector, status: 'found', completedAt: '2026-01-01T00:00:00Z' },
        ],
      });
      vi.mocked(api.queryFilesContent).mockResolvedValue({
        results: [
          {
            ...selector,
            status: 'ready',
            fileFormat: 'MD',
            data: 'server content',
          },
        ],
      });
    };

    it('records an edit the API failed to save and returns it as failed', async () => {
      const settings = buildSettings();
      editTranslation('changed content');
      vi.mocked(api.overwriteTranslations).mockResolvedValue({
        summary: { total: 1, succeeded: 0, failed: 1 },
        results: [
          {
            branchId: 'branch1',
            fileId: 'file1',
            versionId: 'version1',
            locale: 'ja',
            status: 'failed',
            error: 'translation not found',
          },
        ],
      });

      const results = await collectAndSendUserEditDiffs(files, settings);

      expect(results).toEqual({
        saved: [],
        failed: [
          expect.objectContaining({
            fileName: 'docs/doc.md',
            fileId: 'file1',
            locale: 'ja',
          }),
        ],
      });
      expect(getWarnings()).toEqual([
        {
          category: 'failed_edit_save',
          fileName: 'docs/doc.md',
          reason: 'Locale ja: translation not found',
        },
      ]);
    });

    it('skips an emptied translation, which the API cannot save', async () => {
      const settings = buildSettings();
      editTranslation('');

      const results = await collectAndSendUserEditDiffs(files, settings);

      expect(results).toEqual({ saved: [], failed: [] });
      expect(api.overwriteTranslations).not.toHaveBeenCalled();
      expect(getWarnings()).toEqual([
        {
          category: 'skipped_file',
          fileName: 'docs/ja/doc.md',
          reason: 'Edited file is empty, so its changes cannot be submitted',
        },
      ]);
    });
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

    vi.mocked(api.queryFiles).mockResolvedValue({
      results: [
        {
          status: 'found',
          branchId: 'branch1',
          fileId: 'file1',
          versionId: 'version1',
          locale: 'ja',
          completedAt: new Date().toISOString(),
        },
      ],
    });

    vi.mocked(api.queryFilesContent).mockResolvedValue({
      results: [
        {
          status: 'ready',
          branchId: 'branch1',
          fileId: 'file1',
          versionId: 'version1',
          locale: 'ja',
          fileFormat: 'MD',
          data: 'server content',
        },
      ],
    });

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

    expect(api.queryFiles).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.queryFiles).mock.calls[0][0][0].versionId).toBe(
      'version1'
    );
    expect(api.queryFilesContent).toHaveBeenCalledTimes(1);
    expect(api.overwriteTranslations).toHaveBeenCalledTimes(1);
  });

  describe('GT JSON translations', () => {
    const file = {
      fileName: TEMPLATE_FILE_NAME,
      fileFormat: 'GTJSON',
      branchId: 'branch1',
      fileId: 'file1',
      versionId: 'version1',
    } satisfies FileReference;
    const stored = JSON.stringify({ b: 'B', a: { d: 'D', c: 'C' } });
    const downloaded = JSON.stringify(
      { a: { c: 'C', d: 'D' }, b: 'B' },
      null,
      2
    );

    const compare = async (local: string, baseline = stored) => {
      const settings = buildSettings();
      settings.files.placeholderPaths = {
        gt: path.join(tempDir, '[locale].json'),
      };
      fs.writeFileSync('ja.json', local);
      const updatedAt = '2026-01-01T00:00:00Z';
      writeLockFile({
        version: 1,
        entries: { branch1: { file1: { version1: { ja: { updatedAt } } } } },
      });
      api.queryFiles.mockResolvedValue({
        results: [{ status: 'found', completedAt: updatedAt }],
      });
      api.queryFilesContent.mockResolvedValue({
        results: [{ status: 'ready', fileFormat: 'GTJSON', data: baseline }],
      });
      await collectAndSendUserEditDiffs([file], settings);
    };

    it('skips a download whose keys were sorted at every level', async () => {
      await compare(downloaded);
      expect(api.overwriteTranslations).not.toHaveBeenCalled();
      expect(getWarnings()).toEqual([]);
    });

    it('saves the full local content when a value changed', async () => {
      const edited = downloaded.replace('C', 'edited');
      await compare(edited);
      expect(api.overwriteTranslations).toHaveBeenCalledWith([
        expect.objectContaining({ locale: 'ja', content: edited }),
      ]);
    });

    it('reports an edit that cannot be compared with malformed stored JSON', async () => {
      await compare(downloaded, '{');
      expect(api.overwriteTranslations).not.toHaveBeenCalled();
      expect(getWarnings()).toEqual([
        {
          category: 'skipped_file',
          fileName: 'ja.json',
          reason: 'the edit could not be compared with the stored translation',
        },
      ]);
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
      vi.mocked(api.queryFiles).mockImplementation(async (files) => ({
        results: files.map((file) => ({
          ...file,
          status: 'found' as const,
          completedAt: new Date().toISOString(),
        })),
      }));
      vi.mocked(api.queryFilesContent).mockImplementation(async (files) => ({
        results: files.map((file) => ({
          status: 'ready' as const,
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
      }));
    };
    const queriedLocales = () =>
      vi.mocked(api.queryFiles).mock.calls[0][0].map((file) => file.locale);

    it('skips every locale while each slice still hashes to its recorded post-process hash', async () => {
      const settings = buildCatalogSettings();
      const content = pinned(catalog('Hallo'));
      writeCatalog(content);
      writeLockHashes({
        de: hashStringSync(slice(content, 'de')),
        fr: hashStringSync(slice(content, 'fr')),
      });

      await collectAndSendUserEditDiffs([reference], settings);

      expect(api.queryFiles).not.toHaveBeenCalled();
      expect(api.queryFilesContent).not.toHaveBeenCalled();
      expect(api.overwriteTranslations).not.toHaveBeenCalled();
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
      expect(api.queryFiles).not.toHaveBeenCalled();
      expect(api.overwriteTranslations).not.toHaveBeenCalled();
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

      await collectAndSendUserEditDiffs([reference], settings);

      // Only the de slice changed, so only de is checked against the server
      expect(queriedLocales()).toEqual(['de']);
      expect(api.overwriteTranslations).toHaveBeenCalledTimes(1);
      const diffs = vi.mocked(api.overwriteTranslations).mock.calls[0][0];
      expect(diffs).toHaveLength(1);
      expect(diffs[0]).toMatchObject({
        fileName: CATALOG,
        locale: 'de',
        fileId: 'file1',
        versionId: 'version1',
      });
      // The submitted content is the de slice, not the whole catalog
      expect(diffs[0].content).toBe(slice(edited, 'de'));
    });

    it('submits the locale slice against a baseline of nothing when the server payload carries nothing for the locale', async () => {
      const settings = buildCatalogSettings();
      // de written by hand into a catalog the server holds no de for
      const local = pinned(catalog('Hallo'));
      writeCatalog(local);
      writeLockHashes({ de: hashStringSync('stale') });

      vi.mocked(api.queryFiles).mockResolvedValue({
        results: [
          {
            status: 'found',
            branchId: 'branch1',
            fileId: 'file1',
            versionId: 'version1',
            locale: 'de',
            completedAt: new Date().toISOString(),
          },
        ],
      });
      vi.mocked(api.queryFilesContent).mockResolvedValue({
        results: [
          {
            status: 'ready',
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
      });

      await collectAndSendUserEditDiffs([reference], settings);

      expect(api.overwriteTranslations).toHaveBeenCalledTimes(1);
      const diffs = vi.mocked(api.overwriteTranslations).mock.calls[0][0];
      expect(diffs.map((diff) => diff.locale)).toEqual(['de']);
      expect(diffs[0].content).toBe(slice(local, 'de'));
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
      vi.mocked(api.queryFilesContent).mockImplementation(async (files) => ({
        results: files.map((file) => ({
          status: 'ready' as const,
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
      }));

      await collectAndSendUserEditDiffs([reference], settings);

      expect(queriedLocales()).toEqual(['de', 'fr']);
      expect(getWarnings()).toEqual([
        {
          category: 'skipped_file',
          fileName: CATALOG,
          reason: expect.stringContaining('Invalid .xcstrings content'),
        },
      ]);
      expect(api.overwriteTranslations).toHaveBeenCalledTimes(1);
      const diffs = vi.mocked(api.overwriteTranslations).mock.calls[0][0];
      expect(diffs.map((diff) => diff.locale)).toEqual(['fr']);
      expect(diffs[0].content).toBe(slice(JSON.stringify(edited), 'fr'));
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
      vi.mocked(api.queryFiles).mockResolvedValue({
        results: [
          {
            ...translation,
            status: 'found',
            completedAt: new Date().toISOString(),
          },
        ],
      });
      vi.mocked(api.queryFilesContent).mockResolvedValue({
        results: [
          {
            ...translation,
            status: 'ready',
            data: serverData,
            fileFormat: 'JSON',
          },
        ],
      });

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

      expect(api.overwriteTranslations).toHaveBeenCalledTimes(1);
      const [diffs] = vi.mocked(api.overwriteTranslations).mock.calls[0];
      expect(diffs).toHaveLength(1);
      expect(JSON.parse(diffs[0].content)).toEqual(
        JSON.parse(served('はじめに', '基礎'))
      );
    });

    it('submits nothing when the nav behind the $ref matches the stored translation', async () => {
      await run(nav('はじめに', '基本'), served('はじめに', '基本'));

      expect(api.overwriteTranslations).not.toHaveBeenCalled();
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

      expect(api.overwriteTranslations).not.toHaveBeenCalled();
      expect(getWarnings()).toEqual([
        { category: 'skipped_file', fileName: 'docs.json', reason },
      ]);
    });
  });
});
