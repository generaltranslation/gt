import { describe, expect, it, vi } from 'vitest';
import { TEMPLATE_FILE_ID } from '../../utils/constants.js';
import {
  downloadLegacyCatalog,
  parseGtJson,
} from '../downloadLegacyCatalog.js';

const source = { a: 'Save' };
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

describe('downloadLegacyCatalog', () => {
  it('asks for the source and each locale of the version', async () => {
    const client = project([
      { status: 'ready', data: JSON.stringify(source) },
      { status: 'ready', data: JSON.stringify({ type: 'GTJSON', data: fr }) },
      { status: 'not_found' },
    ]);
    expect(
      await downloadLegacyCatalog(
        client as never,
        { versionId: 'version-old', branchId: 'branch-1' },
        ['fr', 'ja']
      )
    ).toEqual({ source, translations: { fr } });
    const selector = {
      fileId: TEMPLATE_FILE_ID,
      versionId: 'version-old',
      branchId: 'branch-1',
    };
    expect(client.queryFilesContent).toHaveBeenCalledWith([
      selector,
      { ...selector, locale: 'fr' },
      { ...selector, locale: 'ja' },
    ]);
  });

  it('reads a file too large to return inline through its download link', async () => {
    const client = project(
      [
        { status: 'ready', data: null, downloadUrl: 'https://download/source' },
        { status: 'ready', data: null, downloadUrl: 'https://download/fr' },
      ],
      { 'https://download/source': source, 'https://download/fr': fr }
    );
    expect(
      await downloadLegacyCatalog(client as never, { versionId: 'v' }, ['fr'])
    ).toEqual({ source, translations: { fr } });
  });

  it.each([
    ['pending', { status: 'pending', data: null }],
    ['not valid JSON', { status: 'ready', data: '{"a": ' }],
  ])('leaves out a translation that is %s', async (_name, result) => {
    const client = project([
      { status: 'ready', data: JSON.stringify(source) },
      result,
    ]);
    expect(
      await downloadLegacyCatalog(client as never, { versionId: 'v' }, ['fr'])
    ).toEqual({ source, translations: {} });
  });

  it('leaves out a translation whose download link fails', async () => {
    const client = {
      queryFilesContent: vi.fn(async () => ({
        results: [
          { status: 'ready', data: JSON.stringify(source) },
          { status: 'ready', data: null, downloadUrl: 'https://download/fr' },
        ],
      })),
      fetchFileDownload: vi.fn(async () => {
        throw new Error('HTTP 403');
      }),
    };
    expect(
      await downloadLegacyCatalog(client as never, { versionId: 'v' }, ['fr'])
    ).toEqual({ source, translations: {} });
  });

  it.each([
    ['not found', { status: 'not_found' }],
    ['not valid JSON', { status: 'ready', data: 'not json' }],
  ])('is undefined when the source is %s', async (_name, result) => {
    expect(
      await downloadLegacyCatalog(
        project([result]) as never,
        { versionId: 'v' },
        []
      )
    ).toBeUndefined();
  });
});

describe('parseGtJson', () => {
  it.each([
    ['flat', '{"a":"Save"}', { a: 'Save' }],
    ['wrapped', '{"type":"GTJSON","data":{"a":"Save"}}', { a: 'Save' }],
    ['not an object', '["Save"]', undefined],
    ['null', 'null', undefined],
    [
      'a wrapper without a data object',
      '{"type":"GTJSON","data":[]}',
      undefined,
    ],
    ['not JSON', '{', undefined],
  ])('reads %s content', (_name, content, expected) => {
    expect(parseGtJson(content)).toEqual(expected);
  });
});
