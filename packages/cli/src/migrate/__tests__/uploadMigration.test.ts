import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileToUpload } from 'generaltranslation';
import { clearWarnings, getWarnings } from '../../state/translateWarnings.js';
import { TEMPLATE_FILE_ID, TEMPLATE_FILE_NAME } from '../../utils/constants.js';
import {
  getSeedVersionId,
  serializeTranslations,
  uploadMigration,
  type MigrationUpload,
  type MigrationUploadClient,
} from '../uploadMigration.js';

const branchData = {
  currentBranch: { id: 'branch-1', name: 'main' },
  incomingBranch: null,
  checkedOutBranch: null,
};
const source: FileToUpload = {
  fileName: TEMPLATE_FILE_NAME,
  fileFormat: 'GTJSON',
  fileId: TEMPLATE_FILE_ID,
  versionId: 'version-new',
  locale: 'en',
  content: JSON.stringify({ b: 'Save', a: 'Cancel' }),
};
const seed = getSeedVersionId('version-new');
const contents = {
  fr: serializeTranslations({ b: 'Enregistrer', a: 'Annuler' }),
  de: serializeTranslations({ b: 'Speichern' }),
};

type Status = 'succeeded' | 'failed';

function createProject({
  sources = {},
  translations = {},
}: {
  /** Upload status by source version. */
  sources?: Record<string, Status>;
  /** Upload status by `version:locale`. */
  translations?: Record<string, Status>;
} = {}) {
  const calls: unknown[][] = [];
  const requests: unknown[] = [];
  const uploaded: Record<string, string> = {};
  const project = {
    uploadSourceFiles: vi.fn(
      async (files: { source: FileToUpload }[], options: unknown) => {
        requests.push(files, options);
        calls.push(['source', files.map((file) => file.source.versionId)]);
        return {
          results: files.map((file) => {
            const status = sources[file.source.versionId] ?? 'succeeded';
            return {
              status,
              ...(status === 'failed' && { error: 'rejected' }),
            };
          }),
        };
      }
    ),
    uploadTranslations: vi.fn(
      async (
        files: {
          source: FileToUpload;
          translations: { locale: string; content: string }[];
        }[]
      ) => {
        requests.push(files);
        const all = files.flatMap((file) =>
          file.translations.map((t) => ({
            key: `${file.source.versionId}:${t.locale}`,
            content: t.content,
          }))
        );
        calls.push(['translations', all.map((t) => t.key)]);
        for (const t of all) uploaded[t.key] = t.content;
        return {
          results: all.map((t) => {
            const status = translations[t.key] ?? 'succeeded';
            return {
              status,
              ...(status === 'failed' && { error: 'rejected' }),
            };
          }),
        };
      }
    ),
  } as unknown as MigrationUploadClient;
  return { project, calls, requests, uploaded };
}

const upload = (
  project: MigrationUploadClient,
  overrides: Partial<MigrationUpload> = {}
): MigrationUpload => ({
  project,
  settings: { defaultLocale: 'en' },
  branchData,
  source,
  contents,
  ...overrides,
});

beforeEach(() => {
  clearWarnings();
});

describe('uploadMigration', () => {
  it('uploads every locale under a seed the current version then follows', async () => {
    const { project, calls, uploaded } = createProject();
    expect(await uploadMigration(upload(project))).toBe(true);
    // The current version takes the seed as its previous version, gets no translation, and ends as the branch head
    expect(calls).toEqual([
      ['source', [seed]],
      ['translations', [`${seed}:fr`]],
      ['translations', [`${seed}:de`]],
      ['source', ['version-new']],
    ]);
    expect(uploaded).toEqual({
      [`${seed}:fr`]: contents.fr,
      [`${seed}:de`]: contents.de,
    });
  });

  it('uploads each source with the fields of a source upload, even when it exists', async () => {
    const { project } = createProject();
    await uploadMigration(upload(project));
    expect(project.uploadSourceFiles).toHaveBeenCalledWith(
      [
        {
          source: expect.objectContaining({
            fileId: TEMPLATE_FILE_ID,
            versionId: seed,
            branchId: 'branch-1',
            locale: 'en',
            content: source.content,
          }),
        },
      ],
      { sourceLocale: 'en' }
    );
  });

  it.each([
    [
      'the seed source',
      { sources: { [seed]: 'failed' as const } },
      [['source', [seed]]],
    ],
    [
      'a seed translation',
      { translations: { [`${seed}:de`]: 'failed' as const } },
      [
        ['source', [seed]],
        ['translations', [`${seed}:fr`]],
        ['translations', [`${seed}:de`]],
      ],
    ],
    [
      'the current source',
      { sources: { 'version-new': 'failed' as const } },
      [
        ['source', [seed]],
        ['translations', [`${seed}:fr`]],
        ['translations', [`${seed}:de`]],
        ['source', ['version-new']],
      ],
    ],
  ])('stops and reports a failure on %s', async (_name, failures, expected) => {
    const { project, calls } = createProject(failures);
    expect(await uploadMigration(upload(project))).toBe(false);
    expect(calls).toEqual(expected);
    expect(getWarnings()).toEqual([
      expect.objectContaining({
        category: 'failed_upload',
        fileName: TEMPLATE_FILE_NAME,
        reason: 'rejected',
      }),
    ]);
  });

  it('sends each locale in its own request with the fields of a translation upload', async () => {
    const { project } = createProject();
    await uploadMigration(upload(project));
    expect(vi.mocked(project.uploadTranslations).mock.calls).toEqual(
      (['fr', 'de'] as const).map((locale) => [
        [
          {
            source: { ...source, versionId: seed, branchId: 'branch-1' },
            translations: [
              {
                fileName: TEMPLATE_FILE_NAME,
                fileFormat: 'GTJSON',
                locale,
                content: contents[locale],
              },
            ],
          },
        ],
      ])
    );
  });

  it('tries every locale after one fails, then reports it and keeps the current source back', async () => {
    const { project, calls } = createProject({
      translations: { [`${seed}:de`]: 'failed' },
    });
    const ja = serializeTranslations({ b: '保存' });
    expect(
      await uploadMigration(upload(project, { contents: { ...contents, ja } }))
    ).toBe(false);
    expect(calls).toEqual([
      ['source', [seed]],
      ['translations', [`${seed}:fr`]],
      ['translations', [`${seed}:de`]],
      ['translations', [`${seed}:ja`]],
    ]);
    expect(getWarnings()).toEqual([
      expect.objectContaining({
        category: 'failed_upload',
        fileName: TEMPLATE_FILE_NAME,
        reason: 'rejected',
      }),
    ]);
  });

  it('never asks to translate again what is already translated', async () => {
    const { project, requests } = createProject();
    await uploadMigration(upload(project));
    expect(requests.length).toBeGreaterThan(0);
    expect(JSON.stringify(requests)).not.toContain('"force"');
  });

  it('gives each current version its own seed', () => {
    expect(getSeedVersionId('version-new')).toBe(seed);
    expect(getSeedVersionId('version-other')).not.toBe(seed);
    expect(seed).not.toBe('version-new');
  });
});
