import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hasLogin } from '@generaltranslation/auth';
import type { FileToUpload } from 'generaltranslation';
import { hashSource } from 'generaltranslation/id';
import type { MessageTree } from '@generaltranslation/icu';
import type { Settings, SupportedLibraries } from '../../../types/index.js';
import {
  TEMPLATE_FILE_ID,
  TEMPLATE_FILE_NAME,
} from '../../../utils/constants.js';
import { hashStringSync } from '../../../utils/hash.js';
import {
  handleMigrate,
  resolveLegacyVersion,
  type MigrateFlags,
} from '../migrate.js';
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

vi.mock('@generaltranslation/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@generaltranslation/auth')>()),
  hasLogin: vi.fn(async () => false),
}));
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
}));
vi.mock('../../../console/logging.js', () => ({
  logErrorAndExit: vi.fn((message: string) => {
    throw new Error(`exit: ${message}`);
  }),
  exitSync: vi.fn((code: number) => {
    throw new Error(`exit ${code}`);
  }),
}));

const treeHash = (source: MessageTree, options: object = {}) =>
  hashSource({ source, ...options, dataFormat: 'MESSAGE_TREE' });
const icuHash = (source: string, options: object = {}) =>
  hashSource({ source, ...options, dataFormat: 'ICU' });
const stringHash = (source: string) =>
  hashSource({ source, dataFormat: 'STRING' });

const library = 'gt-react' as SupportedLibraries;
let tempDir: string;

const hello: MessageTree = ['Hello, ', ['name']];
const helloHash = treeHash(hello);

/** The GTJSON `collectFiles` builds for messages `Save`, `Cancel` (button) and `Hello, {name}`. */
function currentSource(versionId = 'version-new'): FileToUpload {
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
  [helloHash]: ['Bonjour, ', ['name']],
};
const migratedDe = { [treeHash('Save')]: 'Speichern' };

function createProject({
  translations = legacyTranslations,
  currentVersion = 'not_found',
  head,
  branchId,
}: {
  translations?: Record<string, Record<string, string>>;
  branchId?: string;
  currentVersion?: 'found' | 'not_found';
  head?: { versionId: string; branchId: string };
} = {}) {
  const queryFilesContent = vi.fn(async (selectors: { locale: string }[]) => ({
    results: selectors.map((selector) => {
      const translation = translations[selector.locale];
      return translation
        ? { status: 'ready', branchId, data: JSON.stringify(translation) }
        : { status: 'not_found', branchId };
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
    apiKey: 'test-key',
    runtimeCredentials: { projectId: undefined, hasApiKey: false },
    baseUrl: 'https://api.example.com',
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
  translations: Record<string, { postProcessHash?: string }>,
  branchId = 'branch-old'
) =>
  fs.writeFileSync(
    path.join(tempDir, 'gt-lock.json'),
    JSON.stringify({
      version: 2,
      branchId,
      entries: [{ fileId: TEMPLATE_FILE_ID, versionId, translations }],
    })
  );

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
  vi.mocked(requireProject).mockClear();
  vi.mocked(hasLogin).mockClear();
  vi.mocked(collectFiles).mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
  clearWarnings();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('handleMigrate', () => {
  it('downloads the pinned version and uploads the migrated translations without writing translation files', async () => {
    const { queryFilesContent } = createProject();
    writeOutput('fr', 'local fr');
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
        locale: 'fr',
      },
      {
        fileId: TEMPLATE_FILE_ID,
        versionId: 'version-old',
        branchId: 'branch-old',
        locale: 'de',
      },
    ]);
    expect(migration?.unmatched).toEqual([]);
    const [{ source, contents, branchData }] =
      vi.mocked(uploadMigration).mock.calls[0];
    expect(source.versionId).toBe('version-new');
    expect(contents).toEqual({
      fr: serializeTranslations(migratedFr),
      de: serializeTranslations(migratedDe),
    });
    expect(branchData.currentBranch.id).toBe('branch-1');
    expect(readOutput('fr')).toBe('local fr');
    expect(fs.existsSync(outputPath('de'))).toBe(false);
  });

  it('uploads nothing when the current version is already uploaded', async () => {
    const { queryFiles } = createProject({ currentVersion: 'found' });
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
  });

  it('reports no success when the upload failed', async () => {
    createProject();
    vi.mocked(uploadMigration).mockImplementationOnce(async () => {
      recordWarning('failed_upload', TEMPLATE_FILE_NAME, 'rejected');
      return false;
    });
    const success = vi.spyOn(logger, 'success');
    await handleMigrate({} as never, createSettings(), library);
    expect(success).not.toHaveBeenCalled();
  });

  it('uploads nothing when no previous translation can be carried', async () => {
    const { queryFiles } = createProject({
      translations: { fr: { [icuHash('Delete')]: 'Supprimer' } },
    });
    await handleMigrate({} as never, createSettings(), library);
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

  it.each([
    ['uploads', 'a translation', 'Sauvegarder', true],
    ['uploads nothing for', 'the source text', 'Save', false],
  ])(
    '%s %s a --save-local file holds only under the current hash when no message changed its hash',
    async (_verb, _name, local, uploads) => {
      createProject({
        translations: { fr: { [icuHash('Save')]: 'Enregistrer' } },
      });
      writeOutput('fr', serializeTranslations({ [treeHash('Save')]: local }));
      writeLockfile('version-old', { fr: {} });
      await handleMigrate({} as never, createSettings(saveLocal), library);
      expect(vi.mocked(uploadMigration).mock.calls[0]?.[0].contents).toEqual(
        uploads
          ? { fr: serializeTranslations({ [treeHash('Save')]: local }) }
          : undefined
      );
    }
  );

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
          locale: 'fr',
        },
      ])
    );
  });

  it('migrates the downloaded translations over unsaved edits without --save-local', async () => {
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
    await handleMigrate({} as never, createSettings(), library);
    expect(vi.mocked(uploadMigration).mock.calls[0][0].contents.fr).toBe(
      serializeTranslations(migratedFr)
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
      expect(vi.mocked(uploadMigration).mock.calls[0][0].contents.fr).toBe(
        serializeTranslations({ ...migratedFr, [treeHash('Save')]: save })
      );
    }
  );

  it('carries --save-local edits when no translation of the version could be downloaded', async () => {
    createProject({ translations: {} });
    writeOutput('fr', serializeTranslations(legacyTranslations.fr));
    writeLockfile('version-old', { fr: {} });
    await handleMigrate({} as never, createSettings(saveLocal), library);
    expect(vi.mocked(uploadMigration).mock.calls[0][0].contents.fr).toBe(
      serializeTranslations(migratedFr)
    );
  });

  it.each([
    [
      'the translation over a key the local file added with the source text',
      { [stringHash('Save')]: 'Sauver' },
      { [stringHash('Save')]: 'Sauver', [icuHash('Save')]: 'Save' },
      'Sauver',
    ],
    [
      'a key the local file added with a translation',
      { [stringHash('Save')]: 'Sauver' },
      { [stringHash('Save')]: 'Sauver', [icuHash('Save')]: 'Enregistrer' },
      'Enregistrer',
    ],
    [
      'a downloaded value the local file changed to the source text',
      { [icuHash('Save')]: 'Enregistrer', [stringHash('Save')]: 'Sauver' },
      { [icuHash('Save')]: 'Save', [stringHash('Save')]: 'Sauver' },
      'Save',
    ],
  ])(
    'uploads %s with --save-local',
    async (_name, downloaded, local, carried) => {
      createProject({ translations: { fr: downloaded } });
      writeOutput('fr', serializeTranslations(local));
      writeLockfile('version-old', { fr: {} });
      const migration = await handleMigrate(
        {} as never,
        createSettings(saveLocal),
        library
      );
      expect(vi.mocked(uploadMigration).mock.calls[0][0].contents.fr).toBe(
        serializeTranslations({ [treeHash('Save')]: carried })
      );
      expect(migration?.locales.fr?.uncarriedEdits).toEqual([]);
    }
  );

  it('does not upload the source text a --save-local file added for a message the download has no translation of', async () => {
    const downloaded = { [icuHash('Save')]: 'Enregistrer' };
    createProject({ translations: { fr: downloaded } });
    writeOutput(
      'fr',
      serializeTranslations({
        ...downloaded,
        [treeHash('Cancel', { context: 'button' })]: 'Cancel',
      })
    );
    writeLockfile('version-old', { fr: {} });
    await handleMigrate({} as never, createSettings(saveLocal), library);
    expect(vi.mocked(uploadMigration).mock.calls[0][0].contents).toEqual({
      fr: serializeTranslations({ [treeHash('Save')]: 'Enregistrer' }),
    });
  });

  it.each([
    [
      'takes',
      'branch-old',
      {
        fr: serializeTranslations(migratedFr),
        de: serializeTranslations(migratedDe),
      },
    ],
    [
      'does not take',
      'branch-other',
      { fr: serializeTranslations(migratedFr) },
    ],
  ])(
    "%s a file gt-lock.json records on %s as the version's download when that download fails",
    async (_, recordedBranch, contents) => {
      createProject({ translations: { fr: legacyTranslations.fr } });
      const local = serializeTranslations(legacyTranslations.de);
      writeOutput('de', local);
      writeLockfile(
        'version-old',
        { fr: {}, de: { postProcessHash: hashStringSync(local) } },
        recordedBranch
      );
      await handleMigrate({} as never, createSettings(saveLocal), library);
      expect(vi.mocked(uploadMigration).mock.calls[0][0].contents).toEqual(
        contents
      );
    }
  );

  it.each([
    ['takes', 'a version 2 gt-lock.json records it on', 2, 'branch-main'],
    ['does not take', 'only another branch records it in', 1, 'branch-other'],
  ])(
    "%s a file when the pinned version names no branch and %s the API's default branch",
    async (verb, _, lockfileVersion, recordedBranch) => {
      createProject({
        translations: { fr: legacyTranslations.fr },
        branchId: 'branch-main',
      });
      const local = serializeTranslations(legacyTranslations.de);
      writeOutput('de', local);
      const record = { de: { postProcessHash: hashStringSync(local) } };
      fs.writeFileSync(
        path.join(tempDir, 'gt-lock.json'),
        JSON.stringify(
          lockfileVersion === 2
            ? {
                version: 2,
                branchId: recordedBranch,
                entries: [
                  {
                    fileId: TEMPLATE_FILE_ID,
                    versionId: 'version-old',
                    translations: record,
                  },
                ],
              }
            : {
                version: 1,
                entries: {
                  [recordedBranch]: {
                    [TEMPLATE_FILE_ID]: { 'version-old': record },
                  },
                },
              }
        )
      );
      await handleMigrate(
        {} as never,
        createSettings({
          _branchId: undefined,
          ...saveLocal,
        } as Partial<Settings>),
        library
      );
      expect(vi.mocked(uploadMigration).mock.calls[0][0].contents).toEqual({
        fr: serializeTranslations(migratedFr),
        ...(verb === 'takes' && { de: serializeTranslations(migratedDe) }),
      });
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
    expect(vi.mocked(uploadMigration).mock.calls[0][0].contents.fr).toBe(
      serializeTranslations(expected)
    );
  });

  it.each([
    ['edited fr', /is not valid JSON/],
    ['[]', /does not hold translations by hash/],
    ['null', /does not hold translations by hash/],
    ['{"type":"GTJSON","data":null}', /does not hold translations by hash/],
  ])(
    'stops before uploading when --save-local cannot read an edited file holding %s',
    async (local, error) => {
      createProject();
      writeOutput('fr', local);
      writeLockfile('version-old', {
        fr: {
          postProcessHash: hashStringSync(
            serializeTranslations(legacyTranslations.fr)
          ),
        },
      });
      await expect(
        handleMigrate({} as never, createSettings(saveLocal), library)
      ).rejects.toThrow(error);
      expect(uploadMigration).not.toHaveBeenCalled();
    }
  );

  it('does not take a file recorded for an older version as edits to the migrated one', async () => {
    createProject();
    writeOutput(
      'fr',
      serializeTranslations({
        [icuHash('Save')]: legacyTranslations.fr[icuHash('Save')],
      })
    );
    writeLockfile('version-older', { fr: {} });
    await handleMigrate({} as never, createSettings(saveLocal), library);
    expect(vi.mocked(uploadMigration).mock.calls[0][0].contents.fr).toBe(
      serializeTranslations(migratedFr)
    );
  });

  const branchADownload = serializeTranslations({
    ...legacyTranslations.fr,
    [icuHash('Save')]: 'Sauvegarder',
  });

  it.each([
    [
      'carries local edits from the --from-branch entry of gt-lock.json',
      {},
      { ...migratedFr, [treeHash('Save')]: 'Sauvegarder' },
    ],
    [
      'does not take a file gt-lock.json records as downloaded on another branch as edits',
      { fr: { postProcessHash: hashStringSync(branchADownload) } },
      migratedFr,
    ],
  ])('%s', async (_name, branchARecord, expected) => {
    createProject();
    writeOutput('fr', branchADownload);
    fs.writeFileSync(
      path.join(tempDir, 'gt-lock.json'),
      JSON.stringify({
        version: 1,
        entries: {
          'branch-a': { [TEMPLATE_FILE_ID]: { 'version-a': branchARecord } },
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
      serializeTranslations(expected)
    );
  });

  it('does not take a file edited on the branch a version 2 gt-lock.json records when --from-branch names another', async () => {
    createProject({ translations: {} });
    writeOutput('fr', branchADownload);
    writeLockfile(
      'version-old',
      {
        fr: {
          postProcessHash: hashStringSync(
            serializeTranslations(legacyTranslations.fr)
          ),
        },
      },
      'branch-a'
    );
    await expect(
      handleMigrate(
        { fromVersion: 'version-old', fromBranch: 'branch-b' } as never,
        createSettings({
          _branchId: 'branch-a',
          ...saveLocal,
        } as Partial<Settings>),
        library
      )
    ).rejects.toThrow(
      /No translations of the previous version of your messages \(version-old\) were found/
    );
    expect(uploadMigration).not.toHaveBeenCalled();
  });

  it('rejects a local edit that is not a string and carries the valid ones', async () => {
    createProject();
    writeOutput(
      'fr',
      serializeTranslations({
        ...legacyTranslations.fr,
        [icuHash('Save')]: 5,
        [icuHash('Cancel', { context: 'button' })]: 'Annuler',
      })
    );
    writeLockfile('version-old', {
      fr: {
        postProcessHash: hashStringSync(
          serializeTranslations(legacyTranslations.fr)
        ),
      },
    });
    const warn = vi.spyOn(logger, 'warn');
    await handleMigrate({} as never, createSettings(saveLocal), library);
    expect(vi.mocked(uploadMigration).mock.calls[0][0].contents).toEqual({
      fr: serializeTranslations({
        [treeHash('Cancel', { context: 'button' })]: 'Annuler',
        [helloHash]: migratedFr[helloHash],
      }),
      de: serializeTranslations(migratedDe),
    });
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(
        new RegExp(
          `1 previous fr translation\\(s\\) cannot be carried over[\\s\\S]*${treeHash('Save')}: the local translation of a string is not a string`
        )
      )
    );
  });

  it('warns about local edits to messages the migration does not carry', async () => {
    createProject();
    writeOutput(
      'fr',
      serializeTranslations({
        ...legacyTranslations.fr,
        [icuHash('Save')]: 'Sauvegarder',
        [icuHash('Goodbye')]: 'Au revoir',
      })
    );
    writeLockfile('version-old', {
      fr: {
        postProcessHash: hashStringSync(
          serializeTranslations(legacyTranslations.fr)
        ),
      },
    });
    const warn = vi.spyOn(logger, 'warn');
    await handleMigrate({} as never, createSettings(saveLocal), library);
    expect(vi.mocked(uploadMigration).mock.calls[0][0].contents.fr).toBe(
      serializeTranslations({
        ...migratedFr,
        [treeHash('Save')]: 'Sauvegarder',
      })
    );
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        `${outputPath('fr')} has 1 edit(s) to messages that are translated again`
      )
    );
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
    expect(Object.keys(migration?.matches ?? {})).toHaveLength(3);
    expect(fs.existsSync(path.join(tempDir, 'public'))).toBe(false);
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

  it('fails when the pinned version has no translations', async () => {
    createProject({ translations: {} });
    await expect(
      handleMigrate({} as never, createSettings(), library)
    ).rejects.toThrow(
      /No translations of the previous version of your messages \(version-old\) were found/
    );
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

describe('handleMigrate without --local', () => {
  it.each([
    ['127.0.0.1:4321', undefined],
    ['localhost:4321', 'test-key'],
    ['https://invalid host', 'test-key'],
  ] as const)(
    'reports an invalid API URL before authentication for %s',
    async (baseUrl, apiKey) => {
      const settings = createSettings({ baseUrl, apiKey } as Partial<Settings>);

      await expect(
        handleMigrate({ dryRun: true } as MigrateFlags, settings, library)
      ).rejects.toThrow(/API URL is invalid.*GT_API_URL.*baseUrl/);
      expect(hasLogin).not.toHaveBeenCalled();
      expect(requireProject).not.toHaveBeenCalled();
      expect(collectFiles).not.toHaveBeenCalled();
    }
  );

  it('reports a saved login read failure before contacting the API', async () => {
    vi.mocked(hasLogin).mockRejectedValueOnce(
      new Error("EACCES: permission denied, open '/state/gt/credentials.json'")
    );
    const settings = createSettings({ apiKey: undefined } as Partial<Settings>);

    await expect(
      handleMigrate({ dryRun: true } as MigrateFlags, settings, library)
    ).rejects.toThrow(/saved login.*EACCES.*credentials\.json/);
    expect(requireProject).not.toHaveBeenCalled();
    expect(collectFiles).not.toHaveBeenCalled();
  });

  it.each([
    ['all credentials', {}, false],
    ['the project ID', { apiKey: 'test-key' }, true],
    ['both an API key and a login', { projectId: 'project-1' }, false],
  ] as const)(
    'fails before reading or writing translations when missing %s',
    async (_, credentials, signedIn) => {
      vi.mocked(hasLogin).mockResolvedValue(signedIn);
      const original = JSON.stringify(legacyTranslations.fr);
      writeOutput('fr', original);
      const settings = createSettings({
        projectId: undefined,
        apiKey: undefined,
        ...credentials,
      } as Partial<Settings>);
      await expect(
        handleMigrate({} as MigrateFlags, settings, library)
      ).rejects.toThrow(
        /project ID.*GT_API_KEY.*gt login.*gt migrate --local` only if you manage translations independently of General Translation.*retranslate everything/
      );
      expect(readOutput('fr')).toBe(original);
      expect(collectFiles).not.toHaveBeenCalled();
      expect(requireProject).not.toHaveBeenCalled();
      expect(uploadMigration).not.toHaveBeenCalled();
    }
  );
});

describe('handleMigrate --local', () => {
  const localFlags = { local: true } as MigrateFlags;
  const localSettings = (overrides: Partial<Settings> = {}) =>
    createSettings({
      projectId: undefined,
      apiKey: undefined,
      ...overrides,
    } as Partial<Settings>);
  const cancelHash = treeHash('Cancel', { context: 'button' });
  const writeLegacyFiles = () => {
    writeOutput(
      'fr',
      JSON.stringify({
        ...legacyTranslations.fr,
        // `gt generate` fills a message without a translation with its source.
        [cancelHash]: 'Cancel',
        [treeHash('Save')]: null,
      })
    );
    writeOutput(
      'de',
      JSON.stringify({
        ...legacyTranslations.de,
        [treeHash('Save')]: 'Sichern',
      })
    );
  };

  it('writes the migrated translations into the local files over source text and null, keeping the previous hashes and every translation', async () => {
    writeLegacyFiles();
    const de = readOutput('de');
    const migration = await handleMigrate(localFlags, localSettings(), library);
    expect(Object.keys(migration?.matches ?? {})).toHaveLength(3);
    const fr = JSON.parse(readOutput('fr'));
    expect(fr).toEqual({
      ...legacyTranslations.fr,
      ...migratedFr,
    });
    expect(Object.keys(fr)).toEqual([
      ...Object.keys(legacyTranslations.fr),
      cancelHash,
      treeHash('Save'),
      helloHash,
    ]);
    expect(readOutput('de')).toBe(de);
    expect(requireProject).not.toHaveBeenCalled();
    expect(uploadMigration).not.toHaveBeenCalled();
  });

  it('warns about retranslating everything and stays local when cloud credentials are configured', async () => {
    writeLegacyFiles();
    const warn = vi.spyOn(logger, 'warn');
    await handleMigrate(localFlags, createSettings(), library);
    expect(hasLogin).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /only if you manage translations independently of General Translation.*retranslate everything.*GT_API_KEY/
      )
    );
    expect(JSON.parse(readOutput('fr'))).toEqual({
      ...legacyTranslations.fr,
      ...migratedFr,
    });
    expect(requireProject).not.toHaveBeenCalled();
    expect(uploadMigration).not.toHaveBeenCalled();
  });

  it('warns when a saved login takes precedence over the only configured key', async () => {
    const warn = vi.spyOn(logger, 'warn');
    const settings = localSettings({
      runtimeCredentials: { projectId: undefined, hasApiKey: true },
    });
    await handleMigrate({ ...localFlags, dryRun: true }, settings, library);

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('retranslate everything')
    );
    expect(hasLogin).not.toHaveBeenCalled();
    expect(requireProject).not.toHaveBeenCalled();
  });

  it('keeps an empty translation', async () => {
    writeOutput('fr', JSON.stringify({ [icuHash('Save')]: '' }));
    await handleMigrate(localFlags, localSettings(), library);
    expect(JSON.parse(readOutput('fr'))).toEqual({
      [icuHash('Save')]: '',
      [treeHash('Save')]: '',
    });
  });

  it('leaves a translation file that changed during the migration for a rerun and writes the others', async () => {
    writeLegacyFiles();
    const edited = JSON.stringify({
      ...JSON.parse(readOutput('fr')),
      [icuHash('Hello, {name}')]: 'Salut, {name}',
    });
    vi.mocked(collectFiles).mockImplementationOnce(async () => {
      writeOutput('fr', edited);
      return {
        files: [currentSource()],
        reactComponents: 3,
        publishMap: new Map(),
      } as never;
    });
    writeOutput('de', JSON.stringify(legacyTranslations.de));
    const warn = vi.spyOn(logger, 'warn');
    const success = vi.spyOn(logger, 'success');
    await handleMigrate(localFlags, localSettings(), library);
    expect(readOutput('fr')).toBe(edited);
    expect(JSON.parse(readOutput('de'))).toEqual({
      ...legacyTranslations.de,
      ...migratedDe,
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /public\/_gt\/fr\.json changed while `gt migrate --local` ran[\s\S]*Run `gt migrate --local` again/
      )
    );
    expect(success).toHaveBeenCalledWith(
      expect.stringContaining(
        `Wrote the migrated translations to ${path.join('public', '_gt', 'de.json')}.`
      )
    );
  });

  it('writes nothing in a dry run', async () => {
    writeLegacyFiles();
    const fr = readOutput('fr');
    const migration = await handleMigrate(
      { ...localFlags, dryRun: true },
      localSettings(),
      library
    );
    expect(migration?.locales.fr?.translations).toEqual(migratedFr);
    expect(readOutput('fr')).toBe(fr);
  });

  it('does nothing without translation files', async () => {
    expect(
      await handleMigrate(localFlags, localSettings(), library)
    ).toBeUndefined();
    expect(collectFiles).not.toHaveBeenCalled();
  });

  it.each([
    [
      'no files.gt.output',
      { files: undefined },
      /gt\.config\.json has no files\.gt\.output/,
    ],
    [
      'a files.gt.output without [locale]',
      {
        files: {
          placeholderPaths: { gt: 'public/_gt/all.json' },
        },
      },
      /has no \[locale\] placeholder/,
    ],
  ])('fails with %s', async (_, overrides, message) => {
    await expect(
      handleMigrate(
        localFlags,
        localSettings(overrides as Partial<Settings>),
        library
      )
    ).rejects.toThrow(message);
  });

  it.each([
    ['edited fr', /fr\.json is not valid JSON/],
    ['[]', /does not hold translations by hash/],
    [
      '{"type":"GTJSON","data":{}}',
      /fr\.json wraps its translations in \{ "type": "GTJSON", "data" \}/,
    ],
  ])('fails on a translation file holding %s', async (content, message) => {
    writeOutput('fr', content);
    await expect(
      handleMigrate(localFlags, localSettings(), library)
    ).rejects.toThrow(message);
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

  it('takes the branch of --from-version from gt-lock.json when none is set', () => {
    const settings = createSettings({
      _versionId: undefined,
      _branchId: undefined,
    } as Partial<Settings>);
    expect(
      resolveLegacyVersion({ fromVersion: 'version-lock' }, settings)
    ).toEqual({
      versionId: 'version-lock',
      branchId: undefined,
    });
    writeLockfile('version-lock', {}, 'branch-lock');
    expect(
      resolveLegacyVersion({ fromVersion: 'version-lock' }, settings)
    ).toEqual({
      versionId: 'version-lock',
      branchId: 'branch-lock',
    });
    expect(
      resolveLegacyVersion({ fromVersion: 'version-other' }, settings)
    ).toEqual({
      versionId: 'version-other',
      branchId: undefined,
    });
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
    expect(
      resolveLegacyVersion({ fromVersion: 'version-b' }, settings)
    ).toEqual({
      versionId: 'version-b',
      branchId: 'branch-b',
    });
  });

  it('stops when gt-lock.json records --from-version on several branches', () => {
    fs.writeFileSync(
      path.join(tempDir, 'gt-lock.json'),
      JSON.stringify({
        version: 1,
        entries: {
          staging: { [TEMPLATE_FILE_ID]: { 'version-shared': {} } },
          main: { [TEMPLATE_FILE_ID]: { 'version-shared': {} } },
        },
      })
    );
    const settings = createSettings({
      _versionId: undefined,
      _branchId: undefined,
    } as Partial<Settings>);
    expect(() =>
      resolveLegacyVersion({ fromVersion: 'version-shared' }, settings)
    ).toThrow(/several branches[\s\S]*--from-branch/);
    expect(
      resolveLegacyVersion(
        { fromVersion: 'version-shared', fromBranch: 'main' },
        settings
      )
    ).toEqual({ versionId: 'version-shared', branchId: 'main' });
  });

  it('does not pair --from-branch with a version recorded for another branch', () => {
    writeLockfile('version-lock', {}, 'branch-lock');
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
    writeLockfile('version-lock', {}, 'branch-lock');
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
