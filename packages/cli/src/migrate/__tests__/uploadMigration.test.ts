import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileToUpload } from 'generaltranslation';
import { clearWarnings, getWarnings } from '../../state/translateWarnings.js';
import { TEMPLATE_FILE_ID, TEMPLATE_FILE_NAME } from '../../utils/constants.js';
import {
  getSeedVersionId,
  serializeTranslations,
  uploadMigration,
  uploadMissingLocales,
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
  existingLocales = [],
}: {
  /** Upload status by source version. */
  sources?: Record<string, Status>;
  /** Upload status by `version:locale`. */
  translations?: Record<string, Status>;
  existingLocales?: string[];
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
        files: { source: FileToUpload; translations: FileToUpload[] }[]
      ) => {
        requests.push(files);
        const all = files.flatMap((file) => file.translations);
        calls.push([
          'translations',
          all.map((t) => `${t.versionId}:${t.locale}`),
        ]);
        for (const t of all) uploaded[`${t.versionId}:${t.locale}`] = t.content;
        return {
          results: all.map((t) => {
            const status =
              translations[`${t.versionId}:${t.locale}`] ?? 'succeeded';
            return {
              status,
              ...(status === 'failed' && { error: 'rejected' }),
            };
          }),
        };
      }
    ),
    queryFiles: vi.fn(async (selectors: { locale: string }[]) => ({
      results: selectors.map(({ locale }) => ({
        status: existingLocales.includes(locale) ? 'found' : 'not_found',
      })),
    })),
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
  completeLocales: ['fr'],
  ...overrides,
});

beforeEach(() => {
  clearWarnings();
});

describe('uploadMigration', () => {
  it('uploads under the current version when every locale is complete', async () => {
    const { project, calls, uploaded } = createProject();
    const plan = await uploadMigration(
      upload(project, {
        contents: { fr: contents.fr },
        completeLocales: ['fr'],
      })
    );
    expect(plan).toEqual({ kind: 'direct', locales: ['fr'] });
    expect(calls).toEqual([
      ['source', ['version-new']],
      ['translations', ['version-new:fr']],
    ]);
    expect(uploaded['version-new:fr']).toBe(contents.fr);
  });

  it('uploads a partly migrated locale only under a seed the current version follows', async () => {
    const { project, calls, uploaded } = createProject();
    const plan = await uploadMigration(upload(project));
    expect(plan).toEqual({
      kind: 'seed',
      seedVersionId: seed,
      locales: ['de'],
    });
    // The seed goes first, so the current version takes it as its previous version and ends as the branch head
    expect(calls).toEqual([
      ['source', [seed]],
      ['translations', [`${seed}:de`]],
      ['source', ['version-new']],
      ['translations', ['version-new:fr']],
    ]);
    expect(uploaded).toEqual({
      [`${seed}:de`]: contents.de,
      'version-new:fr': contents.fr,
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
      'its source',
      { sources: { [seed]: 'failed' as const } },
      [['source', [seed]]],
    ],
    [
      'its translations',
      { translations: { [`${seed}:de`]: 'failed' as const } },
      [
        ['source', [seed]],
        ['translations', [`${seed}:de`]],
      ],
    ],
  ])(
    'stops before the current version when the seed fails on %s',
    async (_name, failures, expected) => {
      const { project, calls } = createProject(failures);
      expect(await uploadMigration(upload(project))).toEqual({
        kind: 'failed',
      });
      expect(calls).toEqual(expected);
      expect(getWarnings()).toEqual([
        expect.objectContaining({
          category: 'failed_upload',
          fileName: TEMPLATE_FILE_NAME,
          reason: 'rejected',
        }),
      ]);
    }
  );

  it.each([
    ['the current source', { sources: { 'version-new': 'failed' as const } }],
    [
      'a complete locale',
      { translations: { 'version-new:fr': 'failed' as const } },
    ],
  ])('reports a failure when %s fails', async (_name, failures) => {
    const { project } = createProject(failures);
    expect(
      await uploadMigration(upload(project, { contents: { fr: contents.fr } }))
    ).toEqual({ kind: 'failed' });
    expect(getWarnings()).toHaveLength(1);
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

describe('uploadMissingLocales', () => {
  it('uploads only the complete locales the current version does not have', async () => {
    const { project, calls } = createProject({ existingLocales: ['fr'] });
    const missing = await uploadMissingLocales(
      upload(project, { completeLocales: ['fr', 'de'] })
    );
    expect(missing).toEqual(['de']);
    expect(project.queryFiles).toHaveBeenCalledWith([
      {
        fileId: TEMPLATE_FILE_ID,
        versionId: 'version-new',
        branchId: 'branch-1',
        locale: 'fr',
      },
      {
        fileId: TEMPLATE_FILE_ID,
        versionId: 'version-new',
        branchId: 'branch-1',
        locale: 'de',
      },
    ]);
    expect(calls).toEqual([['translations', ['version-new:de']]]);
  });

  it('returns only the locales that uploaded', async () => {
    const { project } = createProject({
      translations: { 'version-new:de': 'failed' },
    });
    expect(
      await uploadMissingLocales(
        upload(project, { completeLocales: ['fr', 'de'] })
      )
    ).toEqual(['fr']);
    expect(getWarnings()).toHaveLength(1);
  });

  it('uploads nothing without a complete locale', async () => {
    const { project } = createProject();
    expect(
      await uploadMissingLocales(upload(project, { completeLocales: [] }))
    ).toEqual([]);
    expect(project.queryFiles).not.toHaveBeenCalled();
  });
});
