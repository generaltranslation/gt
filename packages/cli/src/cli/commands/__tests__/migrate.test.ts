import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileToUpload } from 'generaltranslation';
import { hashSource } from 'generaltranslation/id';
import type { Settings, SupportedLibraries } from '../../../types/index.js';
import {
  TEMPLATE_FILE_ID,
  TEMPLATE_FILE_NAME,
} from '../../../utils/constants.js';
import { handleMigrate, resolveLegacyVersion } from '../migrate.js';
import { collectFiles } from '../../../formats/files/collectFiles.js';
import { requireProject } from '../../../utils/api.js';
import { uploadMigration } from '../../../migrate/uploadMigration.js';
import { logErrorAndExit } from '../../../console/logging.js';
import {
  downloadLegacyCatalog,
  parseGtJson,
} from '../../../migrate/downloadLegacyCatalog.js';
import {
  clearWarnings,
  recordWarning,
} from '../../../state/translateWarnings.js';
import { logger } from '../../../console/logger.js';

vi.mock('../../../formats/files/collectFiles.js', () => ({
  collectFiles: vi.fn(),
}));
vi.mock('../../../utils/api.js', () => ({ requireProject: vi.fn() }));
vi.mock('../../../migrate/uploadMigration.js', () => ({
  uploadMigration: vi.fn(async () => ({ kind: 'direct', locales: [] })),
}));
vi.mock('../../../workflows/steps/BranchStep.js', () => ({
  BranchStep: vi.fn(() => ({
    run: vi.fn(async () => ({
      currentBranch: { id: 'branch-1', name: 'main' },
      incomingBranch: null,
      checkedOutBranch: null,
    })),
  })),
}));
vi.mock('./../utils/validation.js', () => ({
  hasValidLocales: vi.fn(() => true),
  hasValidCredentials: vi.fn(() => true),
}));
vi.mock('../../../console/logging.js', () => ({
  logErrorAndExit: vi.fn((message: string) => {
    throw new Error(`exit: ${message}`);
  }),
  exitSync: vi.fn((code: number) => {
    throw new Error(`exit ${code}`);
  }),
}));

const treeHash = (source: string, options: object = {}) =>
  hashSource({ source, ...options, dataFormat: 'MESSAGE_TREE' });
const icuHash = (source: string, options: object = {}) =>
  hashSource({ source, ...options, dataFormat: 'ICU' });

const library = 'gt-react' as SupportedLibraries;
let tempDir: string;

/** The GTJSON `collectFiles` builds for messages `Save`, `Cancel` (button) and `Hello, {name}`. */
function currentSource(versionId = 'version-new'): FileToUpload {
  const hello = ['Hello, ', ['name']];
  const helloHash = hashSource({
    source: hello as never,
    dataFormat: 'MESSAGE_TREE',
  });
  return {
    fileName: TEMPLATE_FILE_NAME,
    fileFormat: 'GTJSON',
    fileId: TEMPLATE_FILE_ID,
    versionId,
    locale: 'en',
    content: JSON.stringify({
      [treeHash('Save')]: 'Save',
      [treeHash('Cancel', { context: 'button' })]: 'Cancel',
      [helloHash]: hello,
    }),
    formatMetadata: {
      [treeHash('Save')]: {
        hash: treeHash('Save'),
        dataFormat: 'MESSAGE_TREE',
      },
      [treeHash('Cancel', { context: 'button' })]: {
        hash: treeHash('Cancel', { context: 'button' }),
        context: 'button',
        dataFormat: 'MESSAGE_TREE',
      },
      [helloHash]: { hash: helloHash, dataFormat: 'MESSAGE_TREE' },
    },
  };
}

const legacySource = {
  [icuHash('Save')]: 'Save',
  [icuHash('Cancel', { context: 'button' })]: 'Cancel',
  [icuHash('Hello, {name}')]: 'Hello, {name}',
};
const legacyTranslations: Record<string, Record<string, string>> = {
  fr: {
    [icuHash('Save')]: 'Enregistrer',
    [icuHash('Cancel', { context: 'button' })]: "N''annulez",
    [icuHash('Hello, {name}')]: 'Bonjour, {name}',
  },
  de: { [icuHash('Save')]: 'Speichern' },
};

function createProject(sourceStatus: 'ready' | 'not_found' = 'ready') {
  const queryFilesContent = vi.fn(
    async (
      selectors: { locale?: string; versionId: string; branchId?: string }[]
    ) => ({
      results: selectors.map((selector) =>
        selector.locale === undefined
          ? sourceStatus === 'ready'
            ? { status: 'ready', data: JSON.stringify(legacySource) }
            : { status: 'not_found' }
          : legacyTranslations[selector.locale]
            ? {
                status: 'ready',
                // A translation may come wrapped
                data: JSON.stringify({
                  type: 'GTJSON',
                  data: legacyTranslations[selector.locale],
                }),
              }
            : { status: 'not_found' }
      ),
    })
  );
  vi.mocked(requireProject).mockReturnValue({ queryFilesContent } as never);
  return { queryFilesContent };
}

function createSettings(overrides: Partial<Settings> = {}): Settings {
  return {
    defaultLocale: 'en',
    locales: ['fr', 'de'],
    projectId: 'project-1',
    config: path.join(tempDir, 'gt.config.json'),
    _versionId: 'version-old',
    _branchId: 'branch-old',
    files: {
      placeholderPaths: { gt: path.join(tempDir, 'public/_gt/[locale].json') },
    },
    ...overrides,
  } as unknown as Settings;
}

const readOutput = (locale: string) =>
  fs.readFileSync(path.join(tempDir, `public/_gt/${locale}.json`), 'utf8');

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-migrate-command-'));
  vi.mocked(collectFiles).mockResolvedValue({
    files: [currentSource()],
    reactComponents: 3,
    publishMap: new Map(),
  } as never);
  vi.mocked(uploadMigration).mockClear();
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('handleMigrate', () => {
  it('downloads the pinned version, writes the migrated files and uploads them', async () => {
    const { queryFilesContent } = createProject();
    const migration = await handleMigrate(
      {} as never,
      createSettings(),
      library
    );

    expect(queryFilesContent).toHaveBeenCalledWith([
      {
        fileId: TEMPLATE_FILE_ID,
        versionId: 'version-old',
        branchId: 'branch-old',
      },
      {
        fileId: TEMPLATE_FILE_ID,
        versionId: 'version-old',
        branchId: 'branch-old',
        locale: 'fr',
      },
      {
        fileId: TEMPLATE_FILE_ID,
        versionId: 'version-old',
        branchId: 'branch-old',
        locale: 'de',
      },
    ]);
    expect(migration?.unmatched).toHaveLength(1);

    // Written as `gt translate` downloads: sorted keys, 2-space indent
    const fr = {
      [treeHash('Save')]: 'Enregistrer',
      [treeHash('Cancel', { context: 'button' })]: "N'annulez",
    };
    expect(readOutput('fr')).toBe(
      JSON.stringify(
        Object.fromEntries(
          Object.entries(fr).sort(([a], [b]) => (a < b ? -1 : 1))
        ),
        null,
        2
      )
    );
    expect(JSON.parse(readOutput('de'))).toEqual({
      [treeHash('Save')]: 'Speichern',
    });

    expect(uploadMigration).toHaveBeenCalledTimes(1);
    const [{ source, translations, completeLocales, branchData }] =
      vi.mocked(uploadMigration).mock.calls[0];
    expect(source.versionId).toBe('version-new');
    expect(translations).toEqual({
      fr,
      de: { [treeHash('Save')]: 'Speichern' },
    });
    // `Hello, {name}` has values, so no locale is complete
    expect(completeLocales).toEqual([]);
    expect(branchData.currentBranch.id).toBe('branch-1');
  });

  it('says so when part of the upload failed', async () => {
    createProject();
    vi.mocked(uploadMigration).mockImplementationOnce(async () => {
      recordWarning('failed_upload', TEMPLATE_FILE_NAME, 'rejected');
      return { kind: 'seed', seedVersionId: 'seed', locales: ['fr'] };
    });
    const warn = vi.spyOn(logger, 'warn');
    const success = vi.spyOn(logger, 'success');
    await handleMigrate({} as never, createSettings(), library);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('were not uploaded')
    );
    expect(success).not.toHaveBeenCalledWith(
      expect.stringContaining('Uploaded')
    );
    clearWarnings();
  });

  it('writes nothing and uploads nothing in a dry run', async () => {
    createProject();
    const migration = await handleMigrate(
      { dryRun: true } as never,
      createSettings(),
      library
    );
    expect(Object.keys(migration?.matches ?? {})).toHaveLength(2);
    expect(fs.existsSync(path.join(tempDir, 'public'))).toBe(false);
    expect(uploadMigration).not.toHaveBeenCalled();
  });

  it('writes the files without uploading with --no-upload', async () => {
    createProject();
    await handleMigrate({ upload: false } as never, createSettings(), library);
    expect(JSON.parse(readOutput('fr'))[treeHash('Save')]).toBe('Enregistrer');
    expect(uploadMigration).not.toHaveBeenCalled();
  });

  it('does nothing when the messages did not change since the pinned version', async () => {
    const { queryFilesContent } = createProject();
    const migration = await handleMigrate(
      {} as never,
      createSettings({ _versionId: 'version-new' } as Partial<Settings>),
      library
    );
    expect(migration).toBeUndefined();
    expect(queryFilesContent).not.toHaveBeenCalled();
  });

  it('does nothing when the project has no messages', async () => {
    vi.mocked(collectFiles).mockResolvedValue({
      files: [],
      publishMap: new Map(),
    } as never);
    const { queryFilesContent } = createProject();
    expect(
      await handleMigrate({} as never, createSettings(), library)
    ).toBeUndefined();
    expect(queryFilesContent).not.toHaveBeenCalled();
  });

  it('fails when the pinned version is not found', async () => {
    createProject('not_found');
    await expect(
      handleMigrate({} as never, createSettings(), library)
    ).rejects.toThrow(/version-old\) was not found/);
    expect(uploadMigration).not.toHaveBeenCalled();
  });

  it('fails without a version to migrate from', async () => {
    createProject();
    await expect(
      handleMigrate(
        {} as never,
        createSettings({
          _versionId: undefined,
          _branchId: undefined,
        } as Partial<Settings>),
        library
      )
    ).rejects.toThrow(/No previous version/);
    expect(logErrorAndExit).toHaveBeenCalled();
  });
});

describe('resolveLegacyVersion', () => {
  it('prefers --from-version and --from-branch', () => {
    expect(
      resolveLegacyVersion(
        { fromVersion: 'v-flag', fromBranch: 'b-flag' },
        createSettings()
      )
    ).toEqual({ versionId: 'v-flag', branchId: 'b-flag' });
  });

  it('then takes the version pinned in gt.config.json', () => {
    expect(resolveLegacyVersion({}, createSettings())).toEqual({
      versionId: 'version-old',
      branchId: 'branch-old',
    });
  });

  it('then takes the version and branch gt-lock.json recorded for the messages', () => {
    const settings = createSettings({
      _versionId: undefined,
      _branchId: undefined,
    } as Partial<Settings>);
    vi.spyOn(process, 'cwd').mockReturnValue(tempDir);
    expect(resolveLegacyVersion({}, settings)).toBeUndefined();
    fs.writeFileSync(
      path.join(tempDir, 'gt-lock.json'),
      JSON.stringify({
        version: 2,
        branchId: 'branch-lock',
        entries: [
          {
            fileId: TEMPLATE_FILE_ID,
            versionId: 'version-lock',
            translations: {},
          },
        ],
      })
    );
    expect(resolveLegacyVersion({}, settings)).toEqual({
      versionId: 'version-lock',
      branchId: 'branch-lock',
    });
    vi.mocked(process.cwd).mockRestore();
  });
});

describe('downloadLegacyCatalog', () => {
  it('leaves out a locale with no translation', async () => {
    const { queryFilesContent } = createProject();
    const catalog = await downloadLegacyCatalog(
      { queryFilesContent } as never,
      { versionId: 'version-old' },
      ['fr', 'ja']
    );
    expect(catalog).toEqual({
      source: legacySource,
      translations: { fr: legacyTranslations.fr },
    });
  });

  it('reads a file too large to return inline through its download link', async () => {
    const queryFilesContent = vi.fn(async () => ({
      results: [
        { status: 'ready', data: null, downloadUrl: 'https://download/source' },
        { status: 'ready', data: null, downloadUrl: 'https://download/fr' },
      ],
    }));
    const contents: Record<string, unknown> = {
      'https://download/source': legacySource,
      'https://download/fr': legacyTranslations.fr,
    };
    const fetchFileDownload = vi.fn(
      async (url: string) => new Response(JSON.stringify(contents[url])).body!
    );
    expect(
      await downloadLegacyCatalog(
        { queryFilesContent, fetchFileDownload } as never,
        { versionId: 'version-old' },
        ['fr']
      )
    ).toEqual({
      source: legacySource,
      translations: { fr: legacyTranslations.fr },
    });
  });

  it('treats a pending translation as missing', async () => {
    const queryFilesContent = vi.fn(async () => ({
      results: [
        { status: 'ready', data: JSON.stringify(legacySource) },
        { status: 'pending', data: null },
      ],
    }));
    expect(
      await downloadLegacyCatalog(
        { queryFilesContent } as never,
        { versionId: 'version-old' },
        ['fr']
      )
    ).toEqual({ source: legacySource, translations: {} });
  });
});

describe('parseGtJson', () => {
  it.each([
    ['flat', '{"a":"Save"}', { a: 'Save' }],
    ['wrapped', '{"type":"GTJSON","data":{"a":"Save"}}', { a: 'Save' }],
    ['not an object', '["Save"]', {}],
  ])('reads %s content', (_name, content, expected) => {
    expect(parseGtJson(content)).toEqual(expected);
  });
});
