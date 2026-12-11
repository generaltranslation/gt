import { assert, beforeEach, describe, expect, test, vi } from 'vitest';
import type { SanityClient, SanityDocument, Schema } from 'sanity';

const queryFilesContent = vi.fn();
const uploadTranslations = vi.fn();
const queryFiles = vi.fn();
const collectExistingTranslations = vi.fn();

vi.mock('../../adapter/core', async () => {
  const actual =
    await vi.importActual<typeof import('../../adapter/core')>(
      '../../adapter/core'
    );
  return {
    ...actual,
    gt: {
      defaultLocale: 'en',
    },
    projectFor: () => ({
      queryFilesContent: (...args: unknown[]) => queryFilesContent(...args),
      uploadTranslations: (...args: unknown[]) => uploadTranslations(...args),
      queryFiles: (...args: unknown[]) => queryFiles(...args),
    }),
  };
});

vi.mock('../collectExistingTranslations', () => ({
  collectExistingTranslations: (...args: unknown[]) =>
    collectExistingTranslations(...args),
}));

const { captureExistingTranslations } =
  await import('../captureExistingTranslations');

const doc = (id: string, rev: string) =>
  ({ _id: id, _type: 'page', _rev: rev }) as unknown as SanityDocument;

const context = {
  client: {} as SanityClient,
  schema: {} as Schema,
};

const seedFile = (fileId: string, versionId: string) => ({
  status: 'ready' as const,
  fileId,
  versionId,
  branchId: 'branch-1',
  fileName: `sanity/${fileId}`,
  data: '<html><body>source</body></html>',
  metadata: {},
  fileFormat: 'HTML' as const,
});

const run = (documents: SanityDocument[], localeIds = ['es']) =>
  captureExistingTranslations({
    documents,
    localeIds,
    secrets: { organization: 'o', project: 'p' },
    context,
    branchId: 'branch-1',
  });

beforeEach(() => {
  vi.clearAllMocks();
  // Echo every translation as saved unless a test says otherwise.
  uploadTranslations.mockImplementation(
    async (
      files: Array<{
        source: { fileId: string };
        translations: Array<{ locale: string }>;
      }>
    ) => {
      const results = files.flatMap(({ source, translations }) =>
        translations.map(({ locale }) => ({
          fileId: source.fileId,
          locale,
          status: 'succeeded',
        }))
      );
      return {
        summary: {
          total: results.length,
          succeeded: results.length,
          failed: 0,
        },
        results,
      };
    }
  );
  // By default General Translation holds a finished translation for every
  // locale asked about.
  queryFiles.mockImplementation(async (files: object[]) => ({
    results: files.map((file) => ({
      ...file,
      status: 'found',
      completedAt: '2026-01-01T00:00:00Z',
    })),
  }));
  collectExistingTranslations.mockResolvedValue(new Map());
});

describe('captureExistingTranslations', () => {
  test('does nothing without documents or locales', async () => {
    expect(await run([])).toMatchObject({ capturedCount: 0 });
    expect(await run([doc('a', 'rev-1')], [])).toMatchObject({
      capturedCount: 0,
    });
    expect(queryFilesContent).not.toHaveBeenCalled();
  });

  test('pins translations to the version GT already has, not the live _rev', async () => {
    // The live document has moved on to rev-new, but GT still holds rev-old.
    // Pinning to rev-new would mark the not-yet-uploaded version as already
    // translated, and the worker would abandon the job instead of translating.
    queryFilesContent.mockResolvedValue({
      results: [seedFile('a', 'rev-old')],
    });
    collectExistingTranslations.mockResolvedValue(
      new Map([['a', [{ locale: 'es', content: '<html>hola</html>' }]]])
    );

    const result = await run([doc('a', 'rev-new')]);

    expect(result).toMatchObject({ capturedCount: 1, documentCount: 1 });

    const call = uploadTranslations.mock.calls[0];
    assert(call);
    const [files, ...rest] = call;
    expect(rest).toEqual([]);
    expect(files[0].source).toMatchObject({
      fileId: 'a',
      versionId: 'rev-old',
      branchId: 'branch-1',
    });
    expect(files[0].source).not.toHaveProperty('locale');
    expect(files[0].translations[0]).toMatchObject({
      locale: 'es',
      fileId: 'a',
      versionId: 'rev-old',
      branchId: 'branch-1',
    });
  });

  test('asks GT for the latest version rather than naming one', async () => {
    queryFilesContent.mockResolvedValue({
      results: [{ status: 'not_found', fileId: 'a' }],
    });
    await run([doc('a', 'rev-new')]);

    expect(queryFilesContent).toHaveBeenCalledWith([
      { fileId: 'a', branchId: 'branch-1' },
    ]);
  });

  test('skips documents GT has no source file for', async () => {
    queryFilesContent.mockResolvedValue({
      results: [{ status: 'not_found', fileId: 'a' }],
    });

    await run([doc('a', 'rev-1')]);

    expect(uploadTranslations).not.toHaveBeenCalled();
    // Documents with no source file must not reach the collector either.
    expect(collectExistingTranslations).toHaveBeenCalledWith(
      [],
      ['es'],
      context
    );
  });

  test('uploads nothing when Sanity has no existing translations', async () => {
    queryFilesContent.mockResolvedValue({
      results: [seedFile('a', 'rev-old')],
    });
    collectExistingTranslations.mockResolvedValue(new Map());

    const result = await run([doc('a', 'rev-1')]);

    expect(result.capturedCount).toBe(0);
    expect(uploadTranslations).not.toHaveBeenCalled();
  });

  test('carries every collected locale for a document', async () => {
    queryFilesContent.mockResolvedValue({
      results: [seedFile('a', 'rev-old')],
    });
    collectExistingTranslations.mockResolvedValue(
      new Map([
        [
          'a',
          [
            { locale: 'es', content: '<html>hola</html>' },
            { locale: 'fr', content: '<html>bonjour</html>' },
          ],
        ],
      ])
    );

    const result = await run([doc('a', 'rev-1')], ['es', 'fr']);

    expect(result).toMatchObject({ capturedCount: 2, documentCount: 1 });
    const call = uploadTranslations.mock.calls[0];
    assert(call);
    const [files] = call;
    expect(
      files[0].translations.map((t: { locale: string }) => t.locale)
    ).toEqual(['es', 'fr']);
  });

  test('counts only the translations General Translation saved', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    queryFilesContent.mockResolvedValue({
      results: [seedFile('a', 'rev-old'), seedFile('b', 'rev-old')],
    });
    collectExistingTranslations.mockResolvedValue(
      new Map([
        ['a', [{ locale: 'es', content: '<html>hola</html>' }]],
        ['b', [{ locale: 'es', content: '<html>hola</html>' }]],
      ])
    );
    uploadTranslations.mockResolvedValue({
      summary: { total: 2, succeeded: 1, failed: 1 },
      results: [
        { fileId: 'a', locale: 'es', status: 'succeeded' },
        { fileId: 'b', locale: 'es', status: 'failed', error: 'not saved' },
      ],
    });

    const result = await run([doc('a', 'rev-1'), doc('b', 'rev-1')]);

    expect(result).toMatchObject({
      capturedCount: 1,
      documentCount: 1,
      unconfirmedCount: 1,
    });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('b (es): not saved')
    );
    warn.mockRestore();
  });

  test('saves only the locales General Translation already holds a finished translation for', async () => {
    // French was translated from rev-new; Spanish has not been yet, so the
    // Spanish in Sanity still belongs to the older source.
    queryFilesContent.mockResolvedValue({
      results: [seedFile('a', 'rev-new')],
    });
    collectExistingTranslations.mockResolvedValue(
      new Map([
        [
          'a',
          [
            { locale: 'es', content: '<html>hola</html>' },
            { locale: 'fr', content: '<html>bonjour</html>' },
          ],
        ],
      ])
    );
    queryFiles.mockResolvedValue({
      results: [
        { fileId: 'a', status: 'not_found' },
        {
          branchId: 'branch-1',
          fileId: 'a',
          versionId: 'rev-new',
          status: 'found',
          completedAt: '2026-01-01T00:00:00Z',
        },
      ],
    });

    const result = await run([doc('a', 'rev-new')], ['es', 'fr']);

    expect(queryFiles).toHaveBeenCalledWith([
      {
        branchId: 'branch-1',
        fileId: 'a',
        versionId: 'rev-new',
        locale: 'es',
      },
      {
        branchId: 'branch-1',
        fileId: 'a',
        versionId: 'rev-new',
        locale: 'fr',
      },
    ]);
    const [files] = uploadTranslations.mock.calls[0] ?? [];
    expect(
      files?.[0].translations.map((t: { locale: string }) => t.locale)
    ).toEqual(['fr']);
    expect(result).toMatchObject({
      capturedCount: 1,
      documentCount: 1,
      skippedCount: 1,
    });
  });

  test('saves nothing when General Translation holds a newer source that has not been translated', async () => {
    queryFilesContent.mockResolvedValue({
      results: [seedFile('a', 'rev-new')],
    });
    collectExistingTranslations.mockResolvedValue(
      new Map([['a', [{ locale: 'es', content: '<html>hola</html>' }]]])
    );
    queryFiles.mockResolvedValue({
      results: [{ fileId: 'a', status: 'not_found' }],
    });

    const result = await run([doc('a', 'rev-new')]);

    expect(uploadTranslations).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      capturedCount: 0,
      documentCount: 0,
      skippedCount: 1,
    });
  });

  test('does not save over a translation that is still in progress', async () => {
    queryFilesContent.mockResolvedValue({
      results: [seedFile('a', 'rev-new')],
    });
    collectExistingTranslations.mockResolvedValue(
      new Map([['a', [{ locale: 'es', content: '<html>hola</html>' }]]])
    );
    queryFiles.mockResolvedValue({
      results: [
        {
          branchId: 'branch-1',
          fileId: 'a',
          versionId: 'rev-new',
          status: 'pending',
        },
      ],
    });

    const result = await run([doc('a', 'rev-new')]);

    expect(uploadTranslations).not.toHaveBeenCalled();
    expect(result.skippedCount).toBe(1);
  });

  test('counts the translations General Translation confirms it saved', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    queryFilesContent.mockResolvedValue({
      results: [seedFile('a', 'rev-old')],
    });
    collectExistingTranslations.mockResolvedValue(
      new Map([
        [
          'a',
          [
            { locale: 'es', content: '<html>hola</html>' },
            { locale: 'fr', content: '<html>bonjour</html>' },
          ],
        ],
      ])
    );
    uploadTranslations.mockResolvedValue({
      summary: { total: 2, succeeded: 1, failed: 1 },
      results: [
        { fileId: 'a', locale: 'es', status: 'succeeded' },
        { fileId: 'a', locale: 'fr', status: 'failed', error: 'not saved' },
      ],
    });

    const result = await run([doc('a', 'rev-1')], ['es', 'fr']);

    expect(result.capturedCount).toBe(1);
    warn.mockRestore();
  });

  test('reports only what General Translation confirms, by document', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    queryFilesContent.mockResolvedValue({
      results: [seedFile('a', 'rev-a'), seedFile('b', 'rev-b')],
    });
    collectExistingTranslations.mockResolvedValue(
      new Map([
        [
          'a',
          [
            {
              locale: 'es',
              content: '<html>hola</html>',
              document: { id: 'a-es', type: 'page' },
            },
          ],
        ],
        [
          'b',
          [
            {
              locale: 'es',
              content: '<html>adios</html>',
              document: { id: 'b-es', type: 'page' },
            },
          ],
        ],
      ])
    );
    uploadTranslations.mockResolvedValue({
      summary: { total: 2, succeeded: 1, failed: 1 },
      results: [
        { fileId: 'a', locale: 'es', status: 'succeeded' },
        { fileId: 'b', locale: 'es', status: 'failed', error: 'not saved' },
      ],
    });

    const result = await run([doc('a', 'rev-1'), doc('b', 'rev-1')]);

    expect(result).toMatchObject({
      capturedCount: 1,
      documentCount: 1,
      skippedCount: 0,
      unconfirmedCount: 1,
    });
    expect(result.saved).toEqual([
      {
        written: { id: 'a-es', type: 'page' },
        file: { branchId: 'branch-1', fileId: 'a', versionId: 'rev-a' },
        language: 'es',
      },
    ]);
    warn.mockRestore();
  });

  test('counts a save General Translation answers under another spelling of the locale', async () => {
    queryFilesContent.mockResolvedValue({
      results: [seedFile('a', 'rev-old')],
    });
    collectExistingTranslations.mockResolvedValue(
      new Map([
        [
          'a',
          [
            {
              locale: 'pt-br',
              content: '<html>olá</html>',
              document: { id: 'a-pt', type: 'page' },
            },
          ],
        ],
      ])
    );
    uploadTranslations.mockResolvedValue({
      summary: { total: 1, succeeded: 1, failed: 0 },
      results: [{ fileId: 'a', locale: 'pt-BR', status: 'succeeded' }],
    });

    const result = await run([doc('a', 'rev-1')], ['pt-br']);

    expect(result).toMatchObject({ capturedCount: 1, unconfirmedCount: 0 });
    expect(result.saved[0]?.language).toBe('pt-br');
  });
});
