import type { ProjectHandle } from 'generaltranslation';
import { TEMPLATE_FILE_ID } from '../utils/constants.js';
import type { LegacyCatalog } from './migrateCatalog.js';

export type LegacyVersion = { versionId: string; branchId?: string };

/**
 * Downloads the GTJSON source of a version and its translation in each
 * locale. A locale with no translation is left out. Returns undefined when
 * the version has no source.
 */
export async function downloadLegacyCatalog(
  project: Pick<ProjectHandle, 'queryFilesContent' | 'fetchFileDownload'>,
  { versionId, branchId }: LegacyVersion,
  locales: string[]
): Promise<LegacyCatalog | undefined> {
  const selector = {
    fileId: TEMPLATE_FILE_ID,
    versionId,
    ...(branchId && { branchId }),
  };
  const { results } = await project.queryFilesContent([
    selector,
    ...locales.map((locale) => ({ ...selector, locale })),
  ]);
  const [source, ...translations] = results;
  const read = async (result: (typeof results)[number] | undefined) => {
    if (result?.status !== 'ready') return undefined;
    if (typeof result.data === 'string') return result.data;
    // A file too large to return inline comes as a download link.
    if (result.downloadUrl) {
      return new Response(
        await project.fetchFileDownload(result.downloadUrl)
      ).text();
    }
    return undefined;
  };
  const sourceContent = await read(source);
  if (sourceContent === undefined) return undefined;
  const catalog: LegacyCatalog = {
    source: parseGtJson(sourceContent),
    translations: {},
  };
  for (const [index, result] of translations.entries()) {
    const content = await read(result);
    if (content !== undefined) {
      catalog.translations[locales[index]] = parseGtJson(content);
    }
  }
  return catalog;
}

/** Reads GTJSON content, flat or wrapped as `{ type: 'GTJSON', data }`. */
export function parseGtJson(content: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(content);
  if (!isRecord(parsed)) return {};
  if (parsed.type === 'GTJSON' && isRecord(parsed.data)) return parsed.data;
  return parsed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
