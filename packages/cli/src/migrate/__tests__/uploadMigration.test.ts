import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileToUpload } from 'generaltranslation';
import type { Settings } from '../../types/index.js';
import { clearWarnings, getWarnings } from '../../state/translateWarnings.js';
import { TEMPLATE_FILE_ID, TEMPLATE_FILE_NAME } from '../../utils/constants.js';
import {
  getSeedVersionId,
  serializeTranslations,
  uploadMigration,
  uploadMissingLocales,
  type MigrationUploadClient,
} from '../uploadMigration.js';

const calls = vi.hoisted(() => [] as unknown[][]);
const stepSettings = vi.hoisted(() => [] as unknown[]);
const realSourceFails = vi.hoisted(() => ({ value: false }));
const stepContents = vi.hoisted(() => [] as string[]);

vi.mock('../../workflows/steps/UploadSourcesStep.js', () => ({
  UploadSourcesStep: vi.fn(() => ({
    run: vi.fn(async ({ files }: { files: FileToUpload[] }) => {
      calls.push(['source step', files.map((file) => file.versionId)]);
      return realSourceFails.value ? [] : files;
    }),
  })),
}));

vi.mock('../../workflows/steps/UploadTranslationsStep.js', () => ({
  UploadTranslationsStep: vi.fn((_project: unknown, settings: unknown) => {
    stepSettings.push(settings);
    return {
      run: vi.fn(
        async ({
          files,
        }: {
          files: { source: FileToUpload; translations: FileToUpload[] }[];
        }) => {
          calls.push([
            'translations with lockfile',
            files.flatMap(({ translations }) =>
              translations.map((t) => `${t.versionId}:${t.locale}`)
            ),
          ]);
          stepContents.push(
            ...files.flatMap(({ translations }) =>
              translations.map((t) => t.content)
            )
          );
          return [];
        }
      ),
    };
  }),
}));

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
const settings = { defaultLocale: 'en', _branchId: 'branch-old' } as Settings;
const seed = getSeedVersionId('version-new');

function createProject({
  seedSource = 'succeeded',
  seedTranslations = 'succeeded',
}: {
  seedSource?: 'succeeded' | 'failed';
  seedTranslations?: 'succeeded' | 'failed';
} = {}) {
  const requests: unknown[] = [];
  const uploaded: { versionId: string; locale: string; content: string }[] = [];
  const project = {
    uploadSourceFiles: vi.fn(
      async (files: { source: FileToUpload }[], options: unknown) => {
        requests.push(files, options);
        calls.push(['seed source', files.map((file) => file.source.versionId)]);
        return {
          results: files.map(() => ({
            status: seedSource,
            ...(seedSource === 'failed' && { error: 'rejected' }),
          })),
        };
      }
    ),
    uploadTranslations: vi.fn(
      async (files: { translations: FileToUpload[] }[]) => {
        requests.push(files);
        const translations = files.flatMap((file) => file.translations);
        calls.push([
          'translations without lockfile',
          translations.map((t) => `${t.versionId}:${t.locale}`),
        ]);
        uploaded.push(
          ...translations.map(({ versionId, locale, content }) => ({
            versionId,
            locale,
            content,
          }))
        );
        return {
          results: translations.map(() => ({
            status: seedTranslations,
            ...(seedTranslations === 'failed' && { error: 'rejected' }),
          })),
        };
      }
    ),
  } as unknown as MigrationUploadClient;
  return { project, uploaded, requests };
}

beforeEach(() => {
  calls.length = 0;
  stepSettings.length = 0;
  stepContents.length = 0;
  clearWarnings();
  realSourceFails.value = false;
});

describe('uploadMigration', () => {
  const translations = {
    fr: { b: 'Enregistrer', a: 'Annuler' },
    de: { b: 'Speichern' },
    ja: {},
  };

  it('uploads under the current version when every locale is complete', async () => {
    const { project } = createProject();
    const plan = await uploadMigration({
      project,
      settings,
      branchData,
      source,
      translations: { fr: translations.fr },
      completeLocales: ['fr'],
    });
    expect(plan).toEqual({ kind: 'direct', locales: ['fr'] });
    expect(calls).toEqual([
      ['source step', ['version-new']],
      ['translations with lockfile', ['version-new:fr']],
    ]);
    expect(project.uploadSourceFiles).not.toHaveBeenCalled();
  });

  it('uploads a partly migrated locale only under a seed the current version follows', async () => {
    const { project, uploaded } = createProject();
    const plan = await uploadMigration({
      project,
      settings,
      branchData,
      source,
      translations,
      completeLocales: ['fr'],
    });
    expect(plan).toEqual({
      kind: 'seed',
      seedVersionId: seed,
      locales: ['de'],
    });
    // The seed goes first, so the current version takes it as its previous version
    expect(calls).toEqual([
      ['seed source', [seed]],
      ['translations without lockfile', [`${seed}:de`]],
      ['source step', ['version-new']],
      ['translations with lockfile', ['version-new:fr']],
    ]);
    expect(uploaded).toEqual([
      {
        versionId: seed,
        locale: 'de',
        content: serializeTranslations({ b: 'Speichern' }),
      },
    ]);
  });

  it('uploads the seed source itself, so an existing seed becomes the branch head again', async () => {
    const { project } = createProject();
    await uploadMigration({
      project,
      settings,
      branchData,
      source,
      translations,
      completeLocales: ['fr'],
    });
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
      { seedSource: 'failed' as const },
      [['seed source', [seed]]],
    ],
    [
      'its translations',
      { seedTranslations: 'failed' as const },
      [
        ['seed source', [seed]],
        ['translations without lockfile', [`${seed}:de`]],
      ],
    ],
  ])(
    'stops before the current version when the seed fails on %s',
    async (_name, failures, expectedCalls) => {
      const { project } = createProject(failures);
      const plan = await uploadMigration({
        project,
        settings,
        branchData,
        source,
        translations,
        completeLocales: ['fr'],
      });
      expect(plan).toEqual({ kind: 'failed' });
      expect(calls).toEqual(expectedCalls);
      expect(getWarnings()).toEqual([
        expect.objectContaining({
          category: 'failed_upload',
          fileName: TEMPLATE_FILE_NAME,
          reason: 'rejected',
        }),
      ]);
    }
  );

  it('uploads no translation when the current source fails', async () => {
    realSourceFails.value = true;
    const { project } = createProject();
    const plan = await uploadMigration({
      project,
      settings,
      branchData,
      source,
      translations: { fr: translations.fr },
      completeLocales: ['fr'],
    });
    expect(plan).toEqual({ kind: 'failed' });
    expect(calls).toEqual([['source step', ['version-new']]]);
  });

  it('uploads each translation as the file it writes, and records it on the current branch', async () => {
    const { project } = createProject();
    await uploadMigration({
      project,
      settings,
      branchData,
      source,
      translations: { fr: translations.fr },
      completeLocales: ['fr'],
    });
    expect(stepContents).toEqual([
      '{\n  "a": "Annuler",\n  "b": "Enregistrer"\n}',
    ]);
    expect(stepSettings).toEqual([
      expect.objectContaining({ _branchId: 'branch-1' }),
    ]);
  });

  it('never asks to translate again what is already translated', async () => {
    const { project, requests } = createProject();
    await uploadMigration({
      project,
      settings,
      branchData,
      source,
      translations,
      completeLocales: ['fr'],
    });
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
    const queryFiles = vi.fn(async (selectors: { locale: string }[]) => ({
      results: selectors.map(({ locale }) => ({
        status: locale === 'fr' ? 'found' : 'not_found',
      })),
    }));
    const missing = await uploadMissingLocales({
      project: { queryFiles } as unknown as MigrationUploadClient,
      settings,
      branchData,
      source,
      translations: { fr: { b: 'Enregistrer' }, de: { b: 'Speichern' } },
      completeLocales: ['fr', 'de'],
    });
    expect(missing).toEqual(['de']);
    expect(queryFiles).toHaveBeenCalledWith([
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
    expect(calls).toEqual([['translations with lockfile', ['version-new:de']]]);
    expect(stepContents).toEqual([serializeTranslations({ b: 'Speichern' })]);
  });

  it('uploads nothing without a complete locale', async () => {
    const queryFiles = vi.fn();
    expect(
      await uploadMissingLocales({
        project: { queryFiles } as unknown as MigrationUploadClient,
        settings,
        branchData,
        source,
        translations: { de: { b: 'Speichern' } },
        completeLocales: [],
      })
    ).toEqual([]);
    expect(queryFiles).not.toHaveBeenCalled();
  });
});
