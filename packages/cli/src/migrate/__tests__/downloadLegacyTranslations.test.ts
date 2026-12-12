import { describe, expect, it, vi } from 'vitest';
import { TEMPLATE_FILE_ID } from '../../utils/constants.js';
import {
  downloadLegacyTranslations,
  parseGtJson,
} from '../downloadLegacyTranslations.js';

const fr = { a: 'Enregistrer' };

const project = (
  results: object[],
  downloads: Record<string, unknown> = {}
) => ({
  queryFilesContent: vi.fn(async () => ({ results })),
  fetchFileDownload: vi.fn(
    async (url: string) => new Response(JSON.stringify(downloads[url])).body!
  ),
});

describe('downloadLegacyTranslations', () => {
  it('asks for each locale of the version', async () => {
    const client = project([
      { status: 'ready', data: JSON.stringify({ type: 'GTJSON', data: fr }) },
      { status: 'not_found' },
    ]);
    expect(
      await downloadLegacyTranslations(
        client as never,
        { versionId: 'version-old', branchId: 'branch-1' },
        ['fr', 'ja']
      )
    ).toEqual({ translations: { fr }, branchId: undefined });
    const selector = {
      fileId: TEMPLATE_FILE_ID,
      versionId: 'version-old',
      branchId: 'branch-1',
    };
    expect(client.queryFilesContent).toHaveBeenCalledWith([
      { ...selector, locale: 'fr' },
      { ...selector, locale: 'ja' },
    ]);
  });

  it('reads a file too large to return inline through its download link', async () => {
    const client = project(
      [{ status: 'ready', data: null, downloadUrl: 'https://download/fr' }],
      { 'https://download/fr': fr }
    );
    expect(
      await downloadLegacyTranslations(client as never, { versionId: 'v' }, [
        'fr',
      ])
    ).toEqual({ translations: { fr }, branchId: undefined });
  });

  it.each([
    ['pending', { status: 'pending', data: null }],
    ['not found', { status: 'not_found' }],
  ])('leaves out a translation that is %s', async (_name, result) => {
    const client = project([result]);
    expect(
      await downloadLegacyTranslations(client as never, { versionId: 'v' }, [
        'fr',
      ])
    ).toEqual({ translations: {}, branchId: undefined });
  });

  it('leaves out a translation whose download link fails', async () => {
    const client = {
      queryFilesContent: vi.fn(async () => ({
        results: [
          { status: 'ready', data: null, downloadUrl: 'https://download/fr' },
        ],
      })),
      fetchFileDownload: vi.fn(async () => {
        throw new Error('HTTP 403');
      }),
    };
    expect(
      await downloadLegacyTranslations(client as never, { versionId: 'v' }, [
        'fr',
      ])
    ).toEqual({ translations: {}, branchId: undefined });
  });
});

describe('parseGtJson', () => {
  it.each([
    ['flat', '{"a":"Save"}', { a: 'Save' }],
    ['wrapped', '{"type":"GTJSON","data":{"a":"Save"}}', { a: 'Save' }],
  ])('reads %s content', (_name, content, expected) => {
    expect(parseGtJson(content)).toEqual(expected);
  });
});
