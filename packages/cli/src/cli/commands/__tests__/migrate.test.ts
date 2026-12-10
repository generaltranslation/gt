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
import { hashStringSync } from '../../../utils/hash.js';
import { handleMigrate, resolveLegacyVersion } from '../migrate.js';
import { collectFiles } from '../../../formats/files/collectFiles.js';
import { requireProject } from '../../../utils/api.js';
import {
  getSeedVersionId,
  serializeTranslations,
  uploadMigration,
} from '../../../migrate/uploadMigration.js';
import {
  clearWarnings,
  recordWarning,
} from '../../../state/translateWarnings.js';
import { logger } from '../../../console/logger.js';

vi.mock('../../../formats/files/collectFiles.js', () => ({
  collectFiles: vi.fn(),
}));
vi.mock('../../../utils/api.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/api.js')>()),
  requireProject: vi.fn(),
}));
vi.mock('../../../migrate/uploadMigration.js', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('../../../migrate/uploadMigration.js')
  >()),
  uploadMigration: vi.fn(async () => true),
}));
vi.mock('../../../workflows/steps/BranchStep.js', () => ({
  // A function, not an arrow, so the mock can be called with `new`.
  BranchStep: vi.fn(function () {
    return {
      run: vi.fn(async () => ({
        currentBranch: { id: 'branch-1', name: 'main' },
        incomingBranch: null,
        checkedOutBranch: null,
      })),
    };
  }),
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
const migratedFr = {
  [treeHash('Save')]: 'Enregistrer',
  [treeHash('Cancel', { context: 'button' })]: "N'annulez",
};
const migratedDe = { [treeHash('Save')]: 'Speichern' };

function createProject({
  sourceStatus = 'ready',
  currentVersion = 'not_found',
  head,
}: {
  sourceStatus?: 'ready' | 'not_found';
  currentVersion?: 'found' | 'not_found';
  head?: { versionId: string; branchId: string };
} = {}) {
  const queryFilesContent = vi.fn(async (selectors: { locale?: string }[]) => ({
    results: selectors.map((selector) => {
      if (selector.locale === undefined) {
        return sourceStatus === 'ready'
          ? { status: 'ready', data: JSON.stringify(legacySource) }
          : { status: 'not_found' };
      }
      const translation = legacyTranslations[selector.locale];
      return translation
        ? { status: 'ready', data: JSON.stringify(translation) }
        : { status: 'not_found' };
    }),
  }));
  const queryFiles = vi.fn(async (selectors: { versionId?: string }[]) => ({
    results: [
      selectors[0].versionId === undefined
        ? head
          ? { status: 'found', ...head }
          : { status: 'not_found' }
        : { status: currentVersion },
    ],
  }));
  vi.mocked(requireProject).mockReturnValue({
    queryFilesContent,
    queryFiles,
  } as never);
  return { queryFilesContent, queryFiles };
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

const saveLocal = { options: { saveLocal: true } } as Partial<Settings>;

const outputPath = (locale: string) =>
  path.join(tempDir, `public/_gt/${locale}.json`);
const readOutput = (locale: string) =>
  fs.readFileSync(outputPath(locale), 'utf8');
const writeOutput = (locale: string, content: string) => {
  fs.mkdirSync(path.dirname(outputPath(locale)), { recursive: true });
  fs.writeFileSync(outputPath(locale), content);
};
const writeLockfile = (
  versionId: string,
  translations: Record<string, { postProcessHash?: string }>
) =>
  fs.writeFileSync(
    path.join(tempDir, 'gt-lock.json'),
    JSON.stringify({
      version: 2,
      branchId: 'branch-lock',
      entries: [{ fileId: TEMPLATE_FILE_ID, versionId, translations }],
    })
  );
const readLockfileJson = () =>
  JSON.parse(fs.readFileSync(path.join(tempDir, 'gt-lock.json'), 'utf8'));

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-migrate-command-'));
  // gt-lock.json is read from the working directory
  vi.spyOn(process, 'cwd').mockReturnValue(tempDir);
  vi.mocked(collectFiles).mockResolvedValue({
    files: [currentSource()],
    reactComponents: 3,
    publishMap: new Map(),
  } as never);
  vi.mocked(uploadMigration).mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
  clearWarnings();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('handleMigrate', () => {
  it('downloads the pinned version, uploads the migrated translations and then writes them', async () => {
    const { queryFilesContent } = createProject();
    vi.mocked(uploadMigration).mockImplementationOnce(async () => {
      // Files are written only after the upload
      expect(fs.existsSync(outputPath('fr'))).toBe(false);
      return true;
    });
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
    const [{ source, contents, branchData }] =
      vi.mocked(uploadMigration).mock.calls[0];
    expect(source.versionId).toBe('version-new');
    expect(contents).toEqual({
      fr: serializeTranslations(migratedFr),
      de: serializeTranslations(migratedDe),
    });
    expect(branchData.currentBranch.id).toBe('branch-1');
    // Written as `gt translate` downloads: sorted keys, 2-space indent
    expect(readOutput('fr')).toBe(serializeTranslations(migratedFr));
    expect(readOutput('de')).toBe(serializeTranslations(migratedDe));
  });

  it('writes and uploads nothing when the current version is already uploaded', async () => {
    const { queryFiles } = createProject({ currentVersion: 'found' });
    writeOutput('fr', '{"full":"translation"}');
    const info = vi.spyOn(logger, 'info');
    await handleMigrate({} as never, createSettings(), library);
    expect(queryFiles).toHaveBeenCalledWith([
      {
        fileId: TEMPLATE_FILE_ID,
        versionId: 'version-new',
        branchId: 'branch-1',
      },
    ]);
    expect(info).toHaveBeenCalledWith(
      expect.stringContaining('already uploaded')
    );
    expect(uploadMigration).not.toHaveBeenCalled();
    expect(readOutput('fr')).toBe('{"full":"translation"}');
  });

  it('writes nothing when the upload failed', async () => {
    createProject();
    vi.mocked(uploadMigration).mockImplementationOnce(async () => {
      recordWarning('failed_upload', TEMPLATE_FILE_NAME, 'rejected');
      return false;
    });
    const success = vi.spyOn(logger, 'success');
    await handleMigrate({} as never, createSettings(), library);
    expect(success).not.toHaveBeenCalled();
    expect(fs.existsSync(outputPath('fr'))).toBe(false);
  });

  it('uploads nothing when no previous translation can be carried', async () => {
    const { queryFiles } = createProject();
    await handleMigrate(
      {} as never,
      createSettings({ locales: ['ja'] } as Partial<Settings>),
      library
    );
    expect(queryFiles).not.toHaveBeenCalled();
    expect(uploadMigration).not.toHaveBeenCalled();
  });

  it('does nothing when no plain-text message changed its hash', async () => {
    const { queryFiles } = createProject();
    vi.mocked(collectFiles).mockResolvedValue({
      files: [
        {
          ...currentSource(),
          content: JSON.stringify({ [icuHash('Save')]: 'Save' }),
          formatMetadata: { [icuHash('Save')]: { dataFormat: 'ICU' } },
        },
      ],
      publishMap: new Map(),
    } as never);
    await handleMigrate({} as never, createSettings(), library);
    expect(queryFiles).not.toHaveBeenCalled();
    expect(uploadMigration).not.toHaveBeenCalled();
  });

  it('writes nothing with --no-upload when no translation file is configured', async () => {
    createProject();
    const warn = vi.spyOn(logger, 'warn');
    await handleMigrate(
      { upload: false } as never,
      createSettings({ files: undefined } as Partial<Settings>),
      library
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('No local translation file path is configured')
    );
    expect(fs.existsSync(path.join(tempDir, 'public'))).toBe(false);
  });

  it('migrates from the latest version on the server when nothing pins one', async () => {
    const { queryFilesContent } = createProject({
      head: { versionId: 'version-head', branchId: 'branch-main' },
    });
    await handleMigrate(
      { dryRun: true } as never,
      createSettings({
        _versionId: undefined,
        _branchId: undefined,
      } as Partial<Settings>),
      library
    );
    expect(queryFilesContent).toHaveBeenCalledWith(
      expect.arrayContaining([
        {
          fileId: TEMPLATE_FILE_ID,
          versionId: 'version-head',
          branchId: 'branch-main',
        },
      ])
    );
  });

  it('replaces unsaved edits with the platform translations without --save-local', async () => {
    createProject();
    writeOutput(
      'fr',
      serializeTranslations({ [icuHash('Save')]: 'Sauvegarder' })
    );
    writeLockfile('version-old', {
      fr: {
        postProcessHash: hashStringSync(
          serializeTranslations(legacyTranslations.fr)
        ),
      },
    });
    const warn = vi.spyOn(logger, 'warn');
    await handleMigrate({} as never, createSettings(), library);
    expect(vi.mocked(uploadMigration).mock.calls[0][0].contents.fr).toBe(
      serializeTranslations(migratedFr)
    );
    expect(readOutput('fr')).toBe(serializeTranslations(migratedFr));
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /replaced by the translations from the platform[\s\S]*fr\.json/
      )
    );
  });

  it('keeps a recorded translation file with unsaved edits it cannot read with --save-local', async () => {
    createProject();
    writeOutput('fr', 'edited fr');
    writeLockfile('version-old', {
      fr: { postProcessHash: hashStringSync('downloaded fr') },
    });
    const warn = vi.spyOn(logger, 'warn');
    await handleMigrate({} as never, createSettings(saveLocal), library);
    expect(uploadMigration).toHaveBeenCalled();
    expect(readOutput('fr')).toBe('edited fr');
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('has changes that were not uploaded')
    );
  });

  it.each([
    ['an edit gt-lock.json does not account for', 'Sauvegarder', 'hash'],
    ['a file gt-lock.json recorded without a hash', 'Enregistrer', 'none'],
  ])(
    'migrates the previous translation file with %s',
    async (_name, save, record) => {
      createProject();
      const legacyFr = { ...legacyTranslations.fr, [icuHash('Save')]: save };
      writeOutput('fr', serializeTranslations(legacyFr));
      writeLockfile('version-old', {
        fr:
          record === 'hash'
            ? {
                postProcessHash: hashStringSync(
                  serializeTranslations(legacyTranslations.fr)
                ),
              }
            : {},
      });
      await handleMigrate({} as never, createSettings(saveLocal), library);
      const expected = serializeTranslations({
        ...migratedFr,
        [treeHash('Save')]: save,
      });
      expect(vi.mocked(uploadMigration).mock.calls[0][0].contents.fr).toBe(
        expected
      );
      expect(readOutput('fr')).toBe(expected);
    }
  );

  it('migrates a translation removed from the previous translation file as removed', async () => {
    createProject();
    const { [icuHash('Save')]: _save, ...withoutSave } = legacyTranslations.fr;
    writeOutput('fr', serializeTranslations(withoutSave));
    writeLockfile('version-old', {
      fr: {
        postProcessHash: hashStringSync(
          serializeTranslations(legacyTranslations.fr)
        ),
      },
    });
    await handleMigrate({} as never, createSettings(saveLocal), library);
    const { [treeHash('Save')]: _migratedSave, ...expected } = migratedFr;
    const content = serializeTranslations(expected);
    expect(vi.mocked(uploadMigration).mock.calls[0][0].contents.fr).toBe(
      content
    );
    expect(readOutput('fr')).toBe(content);
  });

  it.each([['[]'], ['null'], ['{"type":"GTJSON","data":null}']])(
    'migrates the downloaded translations over an edited file holding %s',
    async (local) => {
      createProject();
      writeOutput('fr', local);
      writeLockfile('version-old', {
        fr: {
          postProcessHash: hashStringSync(
            serializeTranslations(legacyTranslations.fr)
          ),
        },
      });
      await handleMigrate({} as never, createSettings(saveLocal), library);
      expect(vi.mocked(uploadMigration).mock.calls[0][0].contents.fr).toBe(
        serializeTranslations(migratedFr)
      );
      expect(readOutput('fr')).toBe(local);
    }
  );

  it('does not take a file recorded for an older version as edits to the migrated one', async () => {
    createProject();
    const older = serializeTranslations({
      [icuHash('Save')]: legacyTranslations.fr[icuHash('Save')],
    });
    writeOutput('fr', older);
    writeLockfile('version-older', { fr: {} });
    await handleMigrate({} as never, createSettings(saveLocal), library);
    expect(vi.mocked(uploadMigration).mock.calls[0][0].contents.fr).toBe(
      serializeTranslations(migratedFr)
    );
    expect(readOutput('fr')).toBe(older);
  });

  it('carries local edits from the gt-lock.json entry of the --from-branch branch', async () => {
    createProject();
    writeOutput(
      'fr',
      serializeTranslations({
        ...legacyTranslations.fr,
        [icuHash('Save')]: 'Sauvegarder',
      })
    );
    fs.writeFileSync(
      path.join(tempDir, 'gt-lock.json'),
      JSON.stringify({
        version: 1,
        entries: {
          'branch-a': { [TEMPLATE_FILE_ID]: { 'version-a': {} } },
          'branch-b': {
            [TEMPLATE_FILE_ID]: {
              'version-old': {
                fr: {
                  postProcessHash: hashStringSync(
                    serializeTranslations(legacyTranslations.fr)
                  ),
                },
              },
            },
          },
        },
      })
    );
    await handleMigrate(
      { fromVersion: 'version-old', fromBranch: 'branch-b' } as never,
      createSettings({
        _branchId: 'branch-a',
        ...saveLocal,
      } as Partial<Settings>),
      library
    );
    expect(vi.mocked(uploadMigration).mock.calls[0][0].contents.fr).toBe(
      serializeTranslations({
        ...migratedFr,
        [treeHash('Save')]: 'Sauvegarder',
      })
    );
  });

  it('keeps a carried file that changes while the migration uploads', async () => {
    createProject();
    writeOutput('fr', serializeTranslations(legacyTranslations.fr));
    vi.mocked(uploadMigration).mockImplementationOnce(async () => {
      writeOutput('fr', 'saved during the upload');
      return true;
    });
    await handleMigrate({} as never, createSettings(saveLocal), library);
    expect(readOutput('fr')).toBe('saved during the upload');
  });

  it('keeps a previous translation file with an edit that cannot be carried', async () => {
    createProject();
    const edited = serializeTranslations({
      ...legacyTranslations.fr,
      [icuHash('Hello, {name}')]: 'Salut, {name}',
    });
    writeOutput('fr', edited);
    writeLockfile('version-old', {
      fr: {
        postProcessHash: hashStringSync(
          serializeTranslations(legacyTranslations.fr)
        ),
      },
    });
    const warn = vi.spyOn(logger, 'warn');
    await handleMigrate({} as never, createSettings(saveLocal), library);
    expect(readOutput('fr')).toBe(edited);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('could not all be carried over')
    );
  });

  it('keeps a differing file whose gt-lock.json record has no hash', async () => {
    createProject();
    writeOutput('fr', 'corrected fr');
    writeLockfile('version-old', { fr: {} });
    await handleMigrate(
      { upload: false } as never,
      createSettings(saveLocal),
      library
    );
    expect(readOutput('fr')).toBe('corrected fr');
  });

  it('reports why the latest version could not be looked up', async () => {
    vi.mocked(requireProject).mockReturnValue({
      queryFiles: vi.fn(async () => {
        throw new Error('HTTP 401');
      }),
    } as never);
    await expect(
      handleMigrate(
        {} as never,
        createSettings({
          _versionId: undefined,
          _branchId: undefined,
        } as Partial<Settings>),
        library
      )
    ).rejects.toThrow(/exit: .*could not be looked up[\s\S]*HTTP 401/);
  });

  it('asks for the version to migrate from when the latest one is an unfinished seed', async () => {
    createProject({
      head: {
        versionId: getSeedVersionId('version-new'),
        branchId: 'branch-main',
      },
    });
    await expect(
      handleMigrate(
        {} as never,
        createSettings({
          _versionId: undefined,
          _branchId: undefined,
        } as Partial<Settings>),
        library
      )
    ).rejects.toThrow(/earlier `gt migrate` that did not finish/);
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
    const { queryFiles } = createProject();
    await handleMigrate(
      { upload: false } as never,
      createSettings(saveLocal),
      library
    );
    expect(readOutput('fr')).toBe(serializeTranslations(migratedFr));
    expect(queryFiles).not.toHaveBeenCalled();
    expect(uploadMigration).not.toHaveBeenCalled();
  });

  it('keeps a file gt-lock.json records for the current version, and replaces one with unsaved edits', async () => {
    createProject();
    writeOutput('fr', 'current fr');
    writeOutput('de', 'edited de');
    writeLockfile('version-old', {
      fr: { postProcessHash: hashStringSync('current fr') },
      de: { postProcessHash: hashStringSync('downloaded de') },
    });
    const warn = vi.spyOn(logger, 'warn');
    await handleMigrate({ upload: false } as never, createSettings(), library);
    expect(readOutput('fr')).toBe(serializeTranslations(migratedFr));
    expect(readOutput('de')).toBe(serializeTranslations(migratedDe));
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(outputPath('de'))
    );

    writeLockfile('version-new', {
      fr: { postProcessHash: hashStringSync('current fr') },
    });
    writeOutput('fr', 'current fr');
    await handleMigrate({ upload: false } as never, createSettings(), library);
    expect(readOutput('fr')).toBe('current fr');
  });

  it('reports replacing edits to a file an earlier --no-upload run wrote', async () => {
    createProject();
    const settings = createSettings({ locales: ['fr'] } as Partial<Settings>);
    await handleMigrate({ upload: false } as never, settings, library);
    writeOutput('fr', 'corrected fr');
    const warn = vi.spyOn(logger, 'warn');
    await handleMigrate({ upload: false } as never, settings, library);
    expect(readOutput('fr')).toBe(serializeTranslations(migratedFr));
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /replaced by the translations from the platform[\s\S]*fr\.json/
      )
    );
  });

  it('keeps a file an earlier --no-upload run wrote and that was edited since with --save-local', async () => {
    createProject();
    const settings = createSettings({
      locales: ['fr'],
      ...saveLocal,
    } as Partial<Settings>);
    await handleMigrate({ upload: false } as never, settings, library);
    expect(readOutput('fr')).toBe(serializeTranslations(migratedFr));

    writeOutput('fr', 'corrected fr');
    const warn = vi.spyOn(logger, 'warn');
    await handleMigrate({ upload: false } as never, settings, library);
    expect(readOutput('fr')).toBe('corrected fr');
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        `${outputPath('fr')} has changes that were not uploaded`
      )
    );
  });

  it('drops the old version record of a file it rewrites from gt-lock.json', async () => {
    createProject();
    writeOutput('fr', 'downloaded fr');
    writeLockfile('version-old', {
      fr: { postProcessHash: hashStringSync('downloaded fr') },
      de: { postProcessHash: hashStringSync('downloaded de') },
    });
    await handleMigrate(
      { upload: false } as never,
      createSettings({ locales: ['fr'] } as Partial<Settings>),
      library
    );
    // `--save-local` would otherwise read the rewritten fr file as edits to version-old
    expect(readLockfileJson().entries[0].translations).toEqual({
      de: { postProcessHash: hashStringSync('downloaded de') },
    });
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
    createProject({ sourceStatus: 'not_found' });
    await expect(
      handleMigrate({} as never, createSettings(), library)
    ).rejects.toThrow(/version-old\) was not found or could not be read/);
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
    ).rejects.toThrow(
      /No previous version of your messages was found to migrate from/
    );
  });

  it('fails cleanly when the download fails', async () => {
    vi.mocked(requireProject).mockReturnValue({
      queryFilesContent: vi.fn(async () => {
        throw new Error('HTTP 500');
      }),
    } as never);
    await expect(
      handleMigrate({} as never, createSettings(), library)
    ).rejects.toThrow(/exit: .*version-old could not be downloaded/s);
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

  it('does not pair --from-branch with a version recorded for another branch', () => {
    writeLockfile('version-lock', {});
    expect(
      resolveLegacyVersion({ fromBranch: 'branch-other' }, createSettings())
    ).toBeUndefined();
    expect(
      resolveLegacyVersion(
        { fromBranch: 'branch-other' },
        createSettings({ _versionId: undefined } as Partial<Settings>)
      )
    ).toBeUndefined();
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
    expect(resolveLegacyVersion({}, settings)).toBeUndefined();
    writeLockfile('version-lock', {});
    expect(resolveLegacyVersion({}, settings)).toEqual({
      versionId: 'version-lock',
      branchId: 'branch-lock',
    });
  });

  it('reads the --from-branch entry of a gt-lock.json with several branches', () => {
    const settings = createSettings({
      _versionId: undefined,
      _branchId: undefined,
    } as Partial<Settings>);
    fs.writeFileSync(
      path.join(tempDir, 'gt-lock.json'),
      JSON.stringify({
        version: 1,
        entries: {
          'branch-a': { [TEMPLATE_FILE_ID]: { 'version-a': {} } },
          'branch-b': { [TEMPLATE_FILE_ID]: { 'version-b': {} } },
        },
      })
    );
    expect(resolveLegacyVersion({ fromBranch: 'branch-b' }, settings)).toEqual({
      versionId: 'version-b',
      branchId: 'branch-b',
    });
  });
});
