import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileToUpload } from 'generaltranslation';
import type { Settings } from '../../types/index.js';
import { TEMPLATE_FILE_ID, TEMPLATE_FILE_NAME } from '../../utils/constants.js';
import {
  getSeedVersionId,
  uploadMigration,
  type MigrationUploadClient,
} from '../uploadMigration.js';

const calls = vi.hoisted(() => [] as unknown[][]);

vi.mock('../../workflows/steps/UploadSourcesStep.js', () => ({
  UploadSourcesStep: vi.fn(() => ({
    run: vi.fn(async ({ files }: { files: FileToUpload[] }) => {
      calls.push(['sources', files.map((file) => file.versionId)]);
      return files;
    }),
  })),
}));

vi.mock('../../workflows/steps/UploadTranslationsStep.js', () => ({
  UploadTranslationsStep: vi.fn(() => ({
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
        return [];
      }
    ),
  })),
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
  content: JSON.stringify({ a: 'Save', b: 'Cancel' }),
};
const settings = { defaultLocale: 'en' } as Settings;

function createProject(
  existing: 'found' | 'pending' | 'not_found' = 'not_found',
  failUploads = false
) {
  const uploaded: { versionId: string; locale: string; content: unknown }[] =
    [];
  const project = {
    queryFiles: vi.fn(async () => ({ results: [{ status: existing }] })),
    uploadTranslations: vi.fn(
      async (files: { translations: FileToUpload[] }[]) => {
        const translations = files.flatMap((file) => file.translations);
        calls.push([
          'translations without lockfile',
          translations.map((t) => `${t.versionId}:${t.locale}`),
        ]);
        uploaded.push(
          ...translations.map((t) => ({
            versionId: t.versionId,
            locale: t.locale,
            content: JSON.parse(t.content),
          }))
        );
        return {
          results: translations.map(() => ({
            status: failUploads ? 'failed' : 'succeeded',
          })),
        };
      }
    ),
  } as unknown as MigrationUploadClient;
  return { project, uploaded };
}

beforeEach(() => {
  calls.length = 0;
});

describe('uploadMigration', () => {
  const translations = {
    fr: { a: 'Enregistrer', b: 'Annuler' },
    de: { a: 'Speichern' },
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
      ['sources', ['version-new']],
      ['translations with lockfile', ['version-new:fr']],
    ]);
  });

  it('uploads a partly migrated locale only under a seed the current version follows', async () => {
    const { project, uploaded } = createProject();
    const seed = getSeedVersionId('version-new');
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
      locales: ['fr', 'de'],
    });
    // The seed goes first, so the current version takes it as its previous version
    expect(calls).toEqual([
      ['sources', [seed]],
      ['translations without lockfile', [`${seed}:fr`, `${seed}:de`]],
      ['sources', ['version-new']],
      ['translations with lockfile', ['version-new:fr']],
    ]);
    expect(uploaded).toContainEqual({
      versionId: seed,
      locale: 'de',
      content: { a: 'Speichern' },
    });
  });

  it('uploads nothing but the source when no locale has a translation', async () => {
    const { project } = createProject();
    await uploadMigration({
      project,
      settings,
      branchData,
      source,
      translations: { ja: {} },
      completeLocales: [],
    });
    expect(calls).toEqual([['sources', ['version-new']]]);
  });

  it.each(['found', 'pending'] as const)(
    'uploads only complete locales when the current version is already %s',
    async (status) => {
      const { project } = createProject(status);
      const plan = await uploadMigration({
        project,
        settings,
        branchData,
        source,
        translations,
        completeLocales: ['fr'],
      });
      expect(plan).toEqual({ kind: 'existing', locales: ['fr'] });
      expect(calls).toEqual([
        ['translations with lockfile', ['version-new:fr']],
      ]);
    }
  );

  it('still uploads the current version when the seed translations fail', async () => {
    const { project } = createProject('not_found', true);
    await uploadMigration({
      project,
      settings,
      branchData,
      source,
      translations,
      completeLocales: ['fr'],
    });
    expect(calls.at(-2)).toEqual(['sources', ['version-new']]);
  });

  it('gives each current version its own seed', () => {
    expect(getSeedVersionId('version-new')).toBe(
      getSeedVersionId('version-new')
    );
    expect(getSeedVersionId('version-new')).not.toBe(
      getSeedVersionId('version-other')
    );
    expect(getSeedVersionId('version-new')).not.toBe('version-new');
  });
});
